package httpapi

import (
	"database/sql"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"unicode/utf8"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/padron"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/storage"
)

const (
	defaultLimit = 50
	maxLimit     = 100
	maxSearch    = 100 // characters
	rucRule      = "len=11,number"
)

type taxpayerBody struct {
	RUC        string  `json:"ruc"`
	Name       string  `json:"name"`
	Status     string  `json:"status"`
	Condition  *string `json:"condition"`
	Ubigeo     *string `json:"ubigeo"`
	StreetType *string `json:"street_type"`
	StreetName *string `json:"street_name"`
	ZoneCode   *string `json:"zone_code"`
	ZoneType   *string `json:"zone_type"`
	Number     *string `json:"number"`
	Interior   *string `json:"interior"`
	Lot        *string `json:"lot"`
	Apartment  *string `json:"apartment"`
	Block      *string `json:"block"`
	Kilometer  *string `json:"kilometer"`
}

func newTaxpayerBody(t padron.Taxpayer) taxpayerBody {
	return taxpayerBody{
		RUC:        t.RUC,
		Name:       t.Name,
		Status:     t.Status,
		Condition:  nullable(t.Condition),
		Ubigeo:     nullable(t.Ubigeo),
		StreetType: nullable(t.StreetType),
		StreetName: nullable(t.StreetName),
		ZoneCode:   nullable(t.ZoneCode),
		ZoneType:   nullable(t.ZoneType),
		Number:     nullable(t.Number),
		Interior:   nullable(t.Interior),
		Lot:        nullable(t.Lot),
		Apartment:  nullable(t.Apartment),
		Block:      nullable(t.Block),
		Kilometer:  nullable(t.Kilometer),
	}
}

func nullable(s sql.NullString) *string {
	if !s.Valid {
		return nil
	}
	return &s.String
}

func (a api) lookup(w http.ResponseWriter, r *http.Request) {
	ruc := r.PathValue("ruc")
	if a.validate.Var(ruc, rucRule) != nil {
		writeError(w, http.StatusBadRequest, "invalid_ruc", "RUC must contain exactly 11 ASCII digits.")
		return
	}
	meterOf(w).rucs = 1
	row, err := a.registry.Lookup(r.Context(), ruc)
	if err != nil {
		registryError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, newTaxpayerBody(row))
}

type lookupResult struct {
	RUC      string        `json:"ruc"`
	Status   string        `json:"status"`
	Taxpayer *taxpayerBody `json:"taxpayer"`
}

// lookupMany answers every RUC on its own: a bad one does not fail the others.
func (a api) lookupMany(w http.ResponseWriter, r *http.Request) {
	var input struct {
		// Pointers tell a null, which is a malformed body, from an empty RUC.
		RUCs []*string `json:"rucs" validate:"min=1,max=100,dive,required"`
	}
	if !readJSON(w, r, &input) || a.validate.Struct(input) != nil {
		writeError(w, http.StatusBadRequest, "invalid_body", "Expected a JSON object with a list of 1 to 100 RUCs.")
		return
	}
	results := make([]lookupResult, len(input.RUCs))
	var valid []string
	for i, ruc := range input.RUCs {
		results[i] = lookupResult{RUC: *ruc, Status: "invalid"}
		if a.validate.Var(*ruc, rucRule) == nil {
			results[i].Status = "not_found"
			valid = append(valid, *ruc)
		}
	}
	meterOf(w).rucs = len(valid)
	rows, err := a.registry.LookupMany(r.Context(), valid)
	if err != nil {
		registryError(w, r, err)
		return
	}
	for i := range results {
		if row, ok := rows[results[i].RUC]; ok {
			body := newTaxpayerBody(row)
			results[i].Status, results[i].Taxpayer = "found", &body
		}
	}
	writeJSON(w, http.StatusOK, map[string][]lookupResult{"results": results})
}

func (a api) listTaxpayers(w http.ResponseWriter, r *http.Request) {
	query, err := url.ParseQuery(r.URL.RawQuery)
	limit, validLimit := queryInt(query, "limit", defaultLimit)
	offset, validOffset := queryInt(query, "offset", 0)
	if err != nil || !validLimit || !validOffset || limit < 1 || limit > maxLimit || offset < 0 {
		writeError(w, http.StatusBadRequest, "invalid_query", "Expected a limit from 1 to 100 and an offset of 0 or more.")
		return
	}
	if query.Has("after") {
		if query.Has("offset") {
			writeError(w, http.StatusBadRequest, "invalid_query", "Use either after or offset.")
			return
		}
		if len(query["after"]) != 1 || a.validate.Var(query.Get("after"), rucRule) != nil {
			writeError(w, http.StatusBadRequest, "invalid_ruc", "The RUC in after must contain exactly 11 ASCII digits.")
			return
		}
	}
	search := query.Get("search")
	if query.Has("search") && (len(query["search"]) != 1 || search == "" || utf8.RuneCountInString(search) > maxSearch) {
		invalidSearch(w)
		return
	}
	if search != "" {
		meterOf(w).operation = "search"
	}
	page, err := a.registry.List(r.Context(), storage.Query{Limit: limit, Offset: offset, After: query.Get("after"), Search: search})
	if errors.Is(err, storage.ErrInvalidSearch) {
		invalidSearch(w)
		return
	}
	if err != nil {
		registryError(w, r, err)
		return
	}
	items := make([]taxpayerBody, len(page.Items))
	for i, row := range page.Items {
		items[i] = newTaxpayerBody(row)
	}
	writeJSON(w, http.StatusOK, struct {
		Items []taxpayerBody `json:"items"`
		Count int            `json:"count"`
		Total int            `json:"total"`
	}{items, len(items), page.Total})
}

func invalidSearch(w http.ResponseWriter) {
	writeError(w, http.StatusBadRequest, "invalid_query", "Expected a search of 1 to 10 words and up to 100 characters.")
}

// queryInt reads an optional parameter, which must be a number and appear once.
func queryInt(query url.Values, name string, fallback int) (int, bool) {
	if !query.Has(name) {
		return fallback, true
	}
	n, err := strconv.Atoi(query.Get(name))
	return n, err == nil && len(query[name]) == 1
}

func registryError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, storage.ErrNoData):
		w.Header().Set("Retry-After", "120")
		writeError(w, http.StatusServiceUnavailable, "no_data", "The registry has not been loaded yet.")
	case errors.Is(err, storage.ErrNoIndex):
		w.Header().Set("Retry-After", "120")
		writeError(w, http.StatusServiceUnavailable, "search_unavailable", "The next sync will allow searching by name.")
	case errors.Is(err, storage.ErrNotFound):
		writeError(w, http.StatusNotFound, "ruc_not_found", "RUC not found.")
	default:
		internalError(w, r, err)
	}
}
