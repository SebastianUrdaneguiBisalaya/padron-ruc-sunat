package peruruc

import (
	"bufio"
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"iter"
	"math/rand/v2"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Scope defines the permissions of an issued key.
type Scope string

const (
	// Read permits lookups and status checks.
	Read Scope = "read"
	// Write includes Read and permits starting syncs.
	Write Scope = "write"
)

// Key contains the public metadata of a key.
type Key struct {
	// ID identifies the key for revocation.
	ID string `json:"id"`
	// Name is the label chosen when the key was created.
	Name string `json:"name"`
	// Scope sets the key's permissions.
	Scope Scope `json:"scope"`
	// Owner is who uses the key, or nil if it belongs to nobody in particular.
	Owner *string `json:"owner"`
	// RequestsPerMinute is nil without a limit.
	RequestsPerMinute *int `json:"requests_per_minute"`
	// ExpiresAt is nil if the key does not expire.
	ExpiresAt *time.Time `json:"expires_at"`
	// CreatedAt is nil for keys created by version 0.1.0 of the API.
	CreatedAt *time.Time `json:"created_at"`
	// LastUsedAt is nil if the key has not been used.
	LastUsedAt *time.Time `json:"last_used_at"`
	// RevokedAt is nil while the key is active.
	RevokedAt *time.Time `json:"revoked_at"`
}

// CreatedKey includes the one-time credential.
type CreatedKey struct {
	// Key contains the public metadata.
	Key
	// Secret is the credential returned only at creation.
	Secret string `json:"secret"`
}

// Client looks up taxpayers, runs syncs and manages keys. It is safe for concurrent use.
type Client struct {
	base string
	// token is a pointer so that printing the client does not show the key.
	token   *string
	timeout time.Duration
	http    *http.Client
}

// Option customizes a client.
type Option func(*Client)

// WithBaseURL selects a deployment.
func WithBaseURL(base string) Option {
	return func(c *Client) { c.base = strings.TrimRight(base, "/") }
}

// WithTimeout sets the timeout per attempt.
func WithTimeout(d time.Duration) Option { return func(c *Client) { c.timeout = d } }

// WithHTTPClient supplies the transport and client settings. Redirects are disabled.
func WithHTTPClient(h *http.Client) Option { return func(c *Client) { c.http = h } }

// NewClient uses token for bearer authentication. It defaults to
// http://127.0.0.1:8080 and a ten-second timeout. Requests make up to
// three attempts on network errors, HTTP 429 and 5xx responses, except that StartSync
// and CreateKey make only one.
// WatchSync has its own reconnection policy.
func NewClient(token string, opts ...Option) *Client {
	c := &Client{"http://127.0.0.1:8080", &token, 10 * time.Second, &http.Client{}}
	for _, opt := range opts {
		opt(c)
	}
	h := *c.http
	h.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	c.http = &h
	return c
}

func validID(id string) bool {
	_, err := hex.DecodeString(id)
	return len(id) == 32 && err == nil && strings.ToLower(id) == id
}

func (k Key) valid() bool {
	return validID(k.ID) && k.Name != "" && (k.Scope == Read || k.Scope == Write)
}

// Taxpayer is a registry entry. Missing address and condition values are nil.
type Taxpayer struct {
	// RUC is the eleven-digit taxpayer identifier.
	RUC string `json:"ruc"`
	// Name is the taxpayer's registered name.
	Name string `json:"name"`
	// Status is the taxpayer status reported by SUNAT.
	Status string `json:"status"`
	// Condition describes the registered address status.
	Condition *string `json:"condition"`
	// Ubigeo is the geographic code, including leading zeros.
	Ubigeo *string `json:"ubigeo"`
	// StreetType identifies the kind of road.
	StreetType *string `json:"street_type"`
	// StreetName is the registered road name.
	StreetName *string `json:"street_name"`
	// ZoneCode is the registered zone code.
	ZoneCode *string `json:"zone_code"`
	// ZoneType describes the zone.
	ZoneType *string `json:"zone_type"`
	// Number is the street number and may contain letters.
	Number *string `json:"number"`
	// Interior identifies a unit within the building.
	Interior *string `json:"interior"`
	// Lot is the lot identifier.
	Lot *string `json:"lot"`
	// Apartment is the apartment number.
	Apartment *string `json:"apartment"`
	// Block identifies the block.
	Block *string `json:"block"`
	// Kilometer is the distance marker along the road.
	Kilometer *string `json:"kilometer"`
}

// Lookup returns the taxpayer registered under an eleven-digit RUC.
// It returns ErrInvalidRUC for malformed input and matches ErrNotFound
// when the registry has no entry for the RUC.
func (c *Client) Lookup(ctx context.Context, ruc string) (Taxpayer, error) {
	if !validRUC(ruc) {
		return Taxpayer{}, ErrInvalidRUC
	}
	var data json.RawMessage
	if err := c.do(ctx, "GET", "/v1/ruc/"+ruc, nil, 200, &data); err != nil {
		return Taxpayer{}, err
	}
	var taxpayer Taxpayer
	if !taxpayer.decode(data) || taxpayer.RUC != ruc {
		return Taxpayer{}, &APIError{Status: 200}
	}
	return taxpayer, nil
}

func validRUC(ruc string) bool {
	return len(ruc) == 11 && strings.Trim(ruc, "0123456789") == ""
}

func (t *Taxpayer) decode(data []byte) bool {
	// A missing property is invalid even when its value may be null.
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, t) != nil || json.Unmarshal(data, &fields) != nil ||
		!validRUC(t.RUC) || t.Name == "" || t.Status == "" {
		return false
	}
	for _, field := range []string{
		"condition", "ubigeo", "street_type", "street_name", "zone_code", "zone_type",
		"number", "interior", "lot", "apartment", "block", "kilometer",
	} {
		if fields[field] == nil {
			return false
		}
	}
	return true
}

// LookupStatus is what happened with one RUC of a lookup of several.
type LookupStatus string

const (
	// LookupFound means that the result has a taxpayer.
	LookupFound LookupStatus = "found"
	// LookupNotFound means that the RUC is not in the registry.
	LookupNotFound LookupStatus = "not_found"
	// LookupInvalid means that the RUC is not eleven digits.
	LookupInvalid LookupStatus = "invalid"
)

// LookupResult is the answer for one RUC of a lookup of several.
type LookupResult struct {
	// RUC is the one that was requested.
	RUC string
	// Status tells whether the RUC was found.
	Status LookupStatus
	// Taxpayer is nil unless Status is LookupFound.
	Taxpayer *Taxpayer
}

// LookupMany looks up from 1 to 100 RUCs in one request. It returns one result for
// each, in the same order. An invalid or missing RUC does not affect the others, and is
// not an error.
func (c *Client) LookupMany(ctx context.Context, rucs []string) ([]LookupResult, error) {
	if rucs == nil {
		rucs = []string{} // not null
	}
	input, err := json.Marshal(map[string][]string{"rucs": rucs})
	if err != nil {
		return nil, err
	}
	var body struct {
		Results []struct {
			RUC      string          `json:"ruc"`
			Status   LookupStatus    `json:"status"`
			Taxpayer json.RawMessage `json:"taxpayer"`
		} `json:"results"`
	}
	// It changes nothing, so unlike other POST requests it is safe to repeat.
	if err := c.send(ctx, "POST", "/v1/ruc/batch", input, 200, &body, true); err != nil {
		return nil, err
	}
	invalid := &APIError{Status: 200}
	if len(body.Results) != len(rucs) {
		return nil, invalid
	}
	results := make([]LookupResult, len(rucs))
	for i, result := range body.Results {
		results[i] = LookupResult{RUC: rucs[i], Status: result.Status}
		switch result.Status {
		case LookupFound:
			var taxpayer Taxpayer
			if !taxpayer.decode(result.Taxpayer) || taxpayer.RUC != rucs[i] {
				return nil, invalid
			}
			results[i].Taxpayer = &taxpayer
		case LookupNotFound, LookupInvalid:
			if string(result.Taxpayer) != "null" {
				return nil, invalid
			}
		default:
			return nil, invalid
		}
		if result.Status != LookupInvalid && result.RUC != rucs[i] {
			return nil, invalid
		}
	}
	return results, nil
}

// ListOptions selects a page of the registry. The zero value is the first page.
type ListOptions struct {
	// Limit is the number of items per page, from 1 to 100. Zero means 50.
	Limit int
	// Offset is how many taxpayers to skip. A deep offset is slow. It cannot be
	// combined with After.
	Offset int
	// After, if not empty, returns only greater RUCs. It is the fast way to read the
	// whole registry.
	After string
	// Search, if not empty, returns only the taxpayers whose name has all its words, in
	// any order. Case and accents do not matter. Three or more characters also match
	// the start of a word.
	Search string
}

// TaxpayerPage is part of the registry, in ascending RUC order.
type TaxpayerPage struct {
	// Items are the taxpayers of this page.
	Items []Taxpayer
	// Count is the number of items in this page.
	Count int
	// Total is the number of taxpayers in the registry, or of matches in all the pages
	// of a search.
	Total int
}

// ListTaxpayers returns a page of the registry, or of a search. It returns ErrInvalidRUC if After is
// malformed, and an APIError with the code invalid_query for other invalid options.
func (c *Client) ListTaxpayers(ctx context.Context, opts ListOptions) (TaxpayerPage, error) {
	query := url.Values{}
	if opts.Limit != 0 {
		query.Set("limit", strconv.Itoa(opts.Limit))
	}
	if opts.Offset != 0 {
		query.Set("offset", strconv.Itoa(opts.Offset))
	}
	if opts.After != "" {
		if !validRUC(opts.After) {
			return TaxpayerPage{}, ErrInvalidRUC
		}
		query.Set("after", opts.After)
	}
	if opts.Search != "" {
		query.Set("search", opts.Search)
	}
	path := "/v1/ruc"
	if len(query) > 0 {
		path += "?" + query.Encode()
	}
	var body struct {
		Items []json.RawMessage `json:"items"`
		Count *int              `json:"count"`
		Total *int              `json:"total"`
	}
	if err := c.do(ctx, "GET", path, nil, 200, &body); err != nil {
		return TaxpayerPage{}, err
	}
	if body.Items == nil || body.Count == nil || body.Total == nil || *body.Count != len(body.Items) || *body.Total < 0 {
		return TaxpayerPage{}, &APIError{Status: 200}
	}
	page := TaxpayerPage{Items: make([]Taxpayer, len(body.Items)), Count: *body.Count, Total: *body.Total}
	for i, item := range body.Items {
		if !page.Items[i].decode(item) {
			return TaxpayerPage{}, &APIError{Status: 200}
		}
	}
	return page, nil
}

// SyncStatus is the stage or the outcome of a sync.
type SyncStatus string

const (
	// SyncRunning means that the sync has not finished.
	SyncRunning SyncStatus = "running"
	// SyncSucceeded means that the sync replaced the data.
	SyncSucceeded SyncStatus = "succeeded"
	// SyncUnchanged means that SUNAT had not published a new file.
	SyncUnchanged SyncStatus = "unchanged"
	// SyncFailed means that the previous data is still in use.
	SyncFailed SyncStatus = "failed"
)

// SyncStage is what a running sync is doing.
type SyncStage string

const (
	// SyncDownloading means that the file is being received.
	SyncDownloading SyncStage = "downloading"
	// SyncVerifying means that the downloaded file is being checked.
	SyncVerifying SyncStage = "verifying"
	// SyncLoading means that the rows are being stored.
	SyncLoading SyncStage = "loading"
	// SyncIndexing is the last stage, and has no percentage.
	SyncIndexing SyncStage = "indexing"
)

// SyncProgress is how far a running sync has got.
type SyncProgress struct {
	// Stage identifies the current step.
	Stage SyncStage `json:"stage"`
	// Percent is that of the stage, or nil when it cannot be measured.
	Percent *float64 `json:"percent"`
	// BytesReceived goes back if the download has to start again.
	BytesReceived int64 `json:"bytes_received"`
	// BytesTotal is nil while the size of the file is unknown.
	BytesTotal *int64 `json:"bytes_total"`
	// RowsLoaded counts rows that lookups do not see until the sync succeeds.
	RowsLoaded int `json:"rows_loaded"`
	// RowsRejected counts invalid rows seen so far.
	RowsRejected int `json:"rows_rejected"`
}

// Sync is the state of a registry sync.
type Sync struct {
	// Status is the current state or final outcome.
	Status SyncStatus `json:"status"`
	// StartedAt is when the sync began.
	StartedAt time.Time `json:"started_at"`
	// FinishedAt is nil while the sync is running.
	FinishedAt *time.Time `json:"finished_at"`
	// RowsLoaded is 0 unless this sync replaced the data.
	RowsLoaded int `json:"rows_loaded"`
	// RowsRejected counts invalid rows in the sync.
	RowsRejected int `json:"rows_rejected"`
	// Error is nil unless the sync failed.
	Error *string `json:"error"`
	// Progress is nil unless the sync is running.
	Progress *SyncProgress `json:"progress"`
}

func (s *Sync) decode(data []byte) bool {
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, s) != nil || json.Unmarshal(data, &fields) != nil ||
		fields["finished_at"] == nil || fields["error"] == nil || fields["progress"] == nil ||
		!validCount(fields["rows_loaded"], s.RowsLoaded) || !validCount(fields["rows_rejected"], s.RowsRejected) {
		return false
	}
	if p := s.Progress; p != nil {
		var progress map[string]json.RawMessage
		if json.Unmarshal(fields["progress"], &progress) != nil ||
			progress["percent"] == nil || progress["bytes_total"] == nil ||
			!validCount(progress["bytes_received"], p.BytesReceived) ||
			!validCount(progress["rows_loaded"], p.RowsLoaded) ||
			!validCount(progress["rows_rejected"], p.RowsRejected) ||
			(p.Percent != nil && (*p.Percent < 0 || *p.Percent > 100)) {
			return false
		}
		switch p.Stage {
		case SyncDownloading, SyncVerifying, SyncLoading, SyncIndexing:
		default:
			return false
		}
	}
	switch s.Status {
	case SyncRunning, SyncSucceeded, SyncUnchanged, SyncFailed:
		return !s.StartedAt.IsZero() && (s.FinishedAt == nil) == (s.Status == SyncRunning)
	}
	return false
}

// JSON null and missing counts both decode as zero.
func validCount[T int | int64](raw json.RawMessage, value T) bool {
	return raw != nil && string(raw) != "null" && value >= 0
}

// StartSync starts a sync in the background. It needs a key with the Write scope
// and fails with status 409 if a sync is already running. It never retries.
func (c *Client) StartSync(ctx context.Context) (Sync, error) {
	return c.sync(ctx, "POST", "/v1/syncs", 202, nil)
}

// LatestSync returns the running or most recent sync. Its error matches ErrNotFound if
// there has been none.
func (c *Client) LatestSync(ctx context.Context) (Sync, error) {
	return c.sync(ctx, "GET", "/v1/syncs/latest", 200, nil)
}

// watchAttempts is how many connections in a row may fail before giving up.
const watchAttempts = 5

// WatchSync yields the state of the running sync about once per second, and ends
// after yielding its final state. If no sync is running it yields only the most
// recent one, and its error matches ErrNotFound if there has been none.
//
// It reconnects when the connection is cut, and gives up after 5 failures in a
// row. An error is always the last thing it yields. The timeout of the client
// applies to the wait for each state, not to the whole call.
func (c *Client) WatchSync(ctx context.Context) iter.Seq2[Sync, error] {
	return func(yield func(Sync, error) bool) {
		for failures := 0; ; {
			if err := ctx.Err(); err != nil {
				yield(Sync{}, err)
				return
			}
			ended := false
			wait, err := c.watch(ctx, func(s Sync) bool {
				failures = 0
				ended = !yield(s, nil) || s.Status != SyncRunning
				return !ended
			})
			if ended {
				return
			}
			if ctx.Err() != nil {
				yield(Sync{}, ctx.Err())
				return
			}
			if failures++; failures == watchAttempts || wait < 0 {
				yield(Sync{}, err)
				return
			}
			delay := time.Duration(500<<(failures-1))*time.Millisecond + rand.N(100*time.Millisecond)
			select {
			case <-ctx.Done():
				yield(Sync{}, ctx.Err())
				return
			case <-time.After(max(delay, wait)):
			}
		}
	}
}

// watch reads one stream until it is cut or yield returns false. The wait is
// negative if connecting again would not help.
func (c *Client) watch(ctx context.Context, yield func(Sync) bool) (time.Duration, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	idle := time.AfterFunc(c.timeout, cancel)
	defer idle.Stop()
	req, err := http.NewRequestWithContext(ctx, "GET", c.base+"/v1/syncs/latest/events", nil)
	if err != nil {
		return -1, &NetworkError{err}
	}
	req.Header.Set("Authorization", "Bearer "+*c.token)
	req.Header.Set("Accept", "text/event-stream")
	client := *c.http
	client.Timeout = 0 // it would cut the stream
	res, err := client.Do(req)
	if err != nil {
		return 0, &NetworkError{err}
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return c.retryWait(res), c.responseError(res)
	}

	lines := bufio.NewScanner(res.Body)
	lines.Buffer(nil, 1<<20)
	var sawData, sawContent bool
	for lines.Scan() {
		if ctx.Err() != nil {
			return 0, &NetworkError{ctx.Err()}
		}
		// The API sends each state in a single line.
		data, ok := bytes.CutPrefix(lines.Bytes(), []byte("data:"))
		if !ok {
			if line := lines.Bytes(); len(line) > 0 && line[0] != ':' {
				sawContent = true
			}
			continue
		}
		sawData = true
		var state Sync
		if !state.decode(data) {
			return -1, &APIError{Status: 200}
		}
		idle.Stop() // the caller may take its time
		if !yield(state) {
			return 0, nil
		}
		idle.Reset(c.timeout)
	}
	err = lines.Err()
	if err == nil {
		// An empty connection can be retried. A page without events is invalid.
		if sawContent && !sawData {
			return -1, &APIError{Status: 200}
		}
		err = io.ErrUnexpectedEOF
	}
	return 0, &NetworkError{err}
}

func (c *Client) sync(ctx context.Context, method, path string, status int, body []byte) (Sync, error) {
	var data json.RawMessage
	if err := c.do(ctx, method, path, body, status, &data); err != nil {
		return Sync{}, err
	}
	var result Sync
	if !result.decode(data) {
		return Sync{}, &APIError{Status: status}
	}
	return result, nil
}

// KeyOption customizes a new key.
type KeyOption func(map[string]any)

// WithOwner says who uses the key, for example with a user ID of up to 100 characters, to
// filter the usage. A key that several people share needs no owner.
func WithOwner(owner string) KeyOption {
	return func(input map[string]any) { input["owner"] = owner }
}

// WithRequestsPerMinute limits the key, up to 1000000. Over the limit it gets HTTP 429. By
// default there is no limit.
func WithRequestsPerMinute(limit int) KeyOption {
	return func(input map[string]any) { input["requests_per_minute"] = limit }
}

// WithExpiry sets when the key stops working. By default it does not expire.
func WithExpiry(at time.Time) KeyOption {
	return func(input map[string]any) { input["expires_at"] = at }
}

// CreateKey returns the secret once. It never retries the POST.
func (c *Client) CreateKey(ctx context.Context, name string, scope Scope, opts ...KeyOption) (CreatedKey, error) {
	input := map[string]any{"name": name, "scope": scope}
	for _, opt := range opts {
		opt(input)
	}
	body, err := json.Marshal(input)
	if err != nil {
		return CreatedKey{}, err
	}
	var result CreatedKey
	if err = c.do(ctx, "POST", "/v1/keys", body, 201, &result); err != nil {
		return CreatedKey{}, err
	}
	if !result.valid() || result.Secret == "" {
		return CreatedKey{}, &APIError{Status: 201}
	}
	return result, nil
}

// ListKeys returns the keys that are not revoked, without secrets.
func (c *Client) ListKeys(ctx context.Context) ([]Key, error) {
	var list []Key
	if err := c.do(ctx, "GET", "/v1/keys", nil, 200, &list); err != nil {
		return nil, err
	}
	if list == nil {
		return nil, &APIError{Status: 200}
	}
	for _, k := range list {
		if !k.valid() {
			return nil, &APIError{Status: 200}
		}
	}
	return list, nil
}

// RevokeKey removes a key by ID. Repeated calls are safe.
func (c *Client) RevokeKey(ctx context.Context, id string) error {
	if !validID(id) {
		return errors.New("invalid key ID")
	}
	return c.do(ctx, "DELETE", "/v1/keys/"+id, nil, 204, nil)
}

func (c *Client) do(ctx context.Context, method, path string, body []byte, status int, out any) error {
	return c.send(ctx, method, path, body, status, out, method != "POST")
}

func (c *Client) send(ctx context.Context, method, path string, body []byte, status int, out any, retry bool) error {
	for attempt := 0; ; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		wait, err := c.attempt(ctx, method, path, body, status, out)
		if err == nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !retry || attempt == 2 || wait < 0 {
			return err
		}
		delay := time.Duration(100<<attempt)*time.Millisecond + rand.N(100*time.Millisecond)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(max(delay, wait)):
		}
	}
}

func (c *Client) attempt(ctx context.Context, method, path string, body []byte, status int, out any) (time.Duration, error) {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, c.base+path, bytes.NewReader(body))
	if err != nil {
		return -1, &NetworkError{err}
	}
	req.Header.Set("Authorization", "Bearer "+*c.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return 0, &NetworkError{err}
	}
	defer res.Body.Close()
	if res.StatusCode != status {
		return c.retryWait(res), c.responseError(res)
	}
	if out != nil {
		data, err := io.ReadAll(res.Body)
		if err != nil {
			return 0, &NetworkError{err}
		}
		if json.Unmarshal(data, out) != nil {
			return -1, &APIError{Status: status}
		}
	}
	return 0, nil
}

// retryWait is how long to wait before trying again after an unexpected status,
// or a negative number if it would not help.
func (c *Client) retryWait(res *http.Response) time.Duration {
	if res.StatusCode != 429 && (res.StatusCode < 500 || res.StatusCode > 599) {
		return -1
	}
	wait := time.Duration(0)
	raw := res.Header.Get("Retry-After")
	if seconds, err := strconv.ParseUint(raw, 10, 32); err == nil {
		wait = time.Duration(seconds) * time.Second
	} else if date, err := http.ParseTime(raw); err == nil {
		wait = max(0, time.Until(date))
	}
	if wait > c.timeout {
		return -1
	}
	return wait
}
