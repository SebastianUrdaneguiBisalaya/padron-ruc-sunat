package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/keys"
)

// meter observes the answer to a request, to count it.
type meter struct {
	http.ResponseWriter
	operation string
	status    int
	rucs      int
}

func (m *meter) WriteHeader(status int) {
	m.status = status
	m.ResponseWriter.WriteHeader(status)
}

// Unwrap lets http.ResponseController reach the original writer.
func (m *meter) Unwrap() http.ResponseWriter { return m.ResponseWriter }

// failed ignores 404: that a RUC does not exist is a good answer.
func (m *meter) failed() bool {
	return m.status >= http.StatusBadRequest && m.status != http.StatusNotFound
}

// meterOf returns the meter of a request, or a useless one if nobody counts it.
func meterOf(w http.ResponseWriter) *meter {
	if m, ok := w.(*meter); ok {
		return m
	}
	return &meter{}
}

const (
	defaultDays  = 30
	maxHourlyDay = 31
)

type usageBody struct {
	Requests int64 `json:"requests"`
	Errors   int64 `json:"errors"`
	RUCs     int64 `json:"rucs"`
	// Latency is null if there were no requests.
	Latency *float64 `json:"average_latency_ms"`
}

func newUsageBody(c keys.Counts) usageBody {
	body := usageBody{Requests: c.Requests, Errors: c.Errors, RUCs: c.RUCs}
	if c.Requests > 0 {
		average := float64((c.Latency / time.Duration(c.Requests)).Microseconds()) / 1000
		body.Latency = &average
	}
	return body
}

type keyUsageBody struct {
	Key keyBody `json:"key"`
	usageBody
}

func (a api) listUsage(w http.ResponseWriter, r *http.Request) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	period, validPeriod := parsePeriod(query, time.Now())
	limit, validLimit := queryInt(query, "limit", defaultLimit)
	offset, validOffset := queryInt(query, "offset", 0)
	owner := query.Get("owner")
	validOwner := !query.Has("owner") || len(query["owner"]) == 1 && owner != "" && utf8.RuneCountInString(owner) <= 100
	if err != nil || !validPeriod || !validLimit || !validOffset || !validOwner || limit < 1 || limit > maxLimit || offset < 0 {
		invalidUsage(w)
		return
	}
	items, total, err := a.store.ListUsage(r.Context(), period.start, period.end, owner, limit, offset)
	if err != nil {
		internalError(w, r, err)
		return
	}
	bodies := make([]keyUsageBody, len(items))
	for i, item := range items {
		bodies[i] = keyUsageBody{newKeyBody(item.Key), newUsageBody(item.Counts)}
	}
	writeJSON(w, http.StatusOK, struct {
		Items []keyUsageBody `json:"items"`
		Count int            `json:"count"`
		Total int            `json:"total"`
	}{bodies, len(bodies), total})
}

func (a api) keyUsage(w http.ResponseWriter, r *http.Request) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	period, valid := parsePeriod(query, time.Now())
	hourly, validInterval := parseInterval(query)
	if err != nil || !valid || !validInterval || hourly && !period.end.Before(period.start.AddDate(0, 0, maxHourlyDay+1)) {
		invalidUsage(w)
		return
	}
	key, hours, err := a.store.Usage(r.Context(), r.PathValue("id"), period.start, period.end)
	if errors.Is(err, keys.ErrNotFound) {
		writeError(w, http.StatusNotFound, "key_not_found", "API key not found.")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}

	type operationBody struct {
		Operation string `json:"operation"`
		usageBody
	}
	type pointBody struct {
		Start time.Time `json:"start"`
		usageBody
	}
	var total keys.Counts
	operations := map[string]keys.Counts{}
	buckets := map[time.Time]keys.Counts{}
	for _, h := range hours {
		total = total.Add(h.Counts)
		operations[h.Operation] = operations[h.Operation].Add(h.Counts)
		start := period.bucket(h.Hour, hourly)
		buckets[start] = buckets[start].Add(h.Counts)
	}
	body := struct {
		keyUsageBody
		Operations []operationBody `json:"operations"`
		Points     []pointBody     `json:"points"`
	}{keyUsageBody{newKeyBody(key), newUsageBody(total)}, []operationBody{}, []pointBody{}}
	for operation, counts := range operations {
		body.Operations = append(body.Operations, operationBody{operation, newUsageBody(counts)})
	}
	slices.SortFunc(body.Operations, func(a, b operationBody) int { return strings.Compare(a.Operation, b.Operation) })
	for _, start := range period.buckets(hourly) {
		body.Points = append(body.Points, pointBody{start, newUsageBody(buckets[start])})
	}
	writeJSON(w, http.StatusOK, body)
}

func invalidUsage(w http.ResponseWriter) {
	writeError(w, http.StatusBadRequest, "invalid_query",
		"Expected dates such as 2026-12-31 that cover up to 12 months, a valid time zone, and valid values for the other parameters.")
}

// period is a range of whole days in a time zone. The end is not included.
type period struct{ start, end time.Time }

// parsePeriod reads from and to, which are both included, and timezone. It defaults to
// the last 30 days in UTC.
func parsePeriod(query url.Values, now time.Time) (period, bool) {
	for _, name := range []string{"from", "to", "timezone"} {
		if query.Has(name) && (len(query[name]) != 1 || query.Get(name) == "") {
			return period{}, false
		}
	}
	zone, err := time.LoadLocation(query.Get("timezone"))
	if err != nil || query.Get("timezone") == "Local" {
		return period{}, false
	}
	year, month, day := now.In(zone).Date()
	last := time.Date(year, month, day, 0, 0, 0, 0, zone)
	if query.Has("to") {
		if last, err = time.ParseInLocation(time.DateOnly, query.Get("to"), zone); err != nil {
			return period{}, false
		}
	}
	first := last.AddDate(0, 0, 1-defaultDays)
	if query.Has("from") {
		if first, err = time.ParseInLocation(time.DateOnly, query.Get("from"), zone); err != nil {
			return period{}, false
		}
	}
	if first.After(last) || !last.Before(first.AddDate(1, 0, 0)) {
		return period{}, false
	}
	return period{first, last.AddDate(0, 0, 1)}, true
}

func parseInterval(query url.Values) (hourly, valid bool) {
	if !query.Has("interval") {
		return false, true
	}
	interval := query.Get("interval")
	return interval == "hour", len(query["interval"]) == 1 && (interval == "hour" || interval == "day")
}

// bucket returns the start of the hour or the day that an hour belongs to.
func (p period) bucket(hour time.Time, hourly bool) time.Time {
	hour = hour.In(p.start.Location())
	if hourly {
		return hour
	}
	if hour.Before(p.start) {
		return p.start // an hour of UTC that began before a midnight such as 18:15
	}
	year, month, day := hour.Date()
	return time.Date(year, month, day, 0, 0, 0, 0, hour.Location())
}

// buckets returns the start of every hour or day.
func (p period) buckets(hourly bool) []time.Time {
	var out []time.Time
	if hourly {
		// Usage is saved by hours of UTC, which some time zones do not share.
		for t := p.start.Truncate(time.Hour); t.Before(p.end.Truncate(time.Hour)); t = t.Add(time.Hour) {
			out = append(out, t)
		}
		return out
	}
	// Counting from the same date matters where a day may begin at one in the morning.
	year, month, day := p.start.Date()
	for {
		t := time.Date(year, month, day+len(out), 0, 0, 0, 0, p.start.Location())
		if !t.Before(p.end) {
			return out
		}
		out = append(out, t)
	}
}
