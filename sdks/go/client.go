package padronruc

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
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

// Key contains public metadata for an active key.
type Key struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Scope Scope  `json:"scope"`
}

// CreatedKey includes the one-time credential.
type CreatedKey struct {
	Key
	Secret string `json:"secret"`
}

// Client looks up taxpayers, runs syncs and manages keys. It is safe for concurrent use.
type Client struct {
	base, token string
	timeout     time.Duration
	http        *http.Client
}

// Option customizes a client.
type Option func(*Client)

// WithBaseURL selects a deployment.
func WithBaseURL(base string) Option {
	return func(c *Client) { c.base = strings.TrimRight(base, "/") }
}

// WithTimeout sets the timeout per attempt.
func WithTimeout(d time.Duration) Option { return func(c *Client) { c.timeout = d } }

// WithHTTPClient supplies the HTTP transport and client settings.
func WithHTTPClient(h *http.Client) Option { return func(c *Client) { c.http = h } }

// NewClient configures bearer authentication.
func NewClient(token string, opts ...Option) *Client {
	c := &Client{"http://127.0.0.1:8080", token, 10 * time.Second, &http.Client{}}
	for _, opt := range opts {
		opt(c)
	}
	h := *c.http
	h.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	c.http = &h
	return c
}

// APIError reports an unexpected HTTP status or invalid success body.
type APIError struct{ Status int }

func (e *APIError) Error() string { return fmt.Sprintf("unexpected API response (HTTP %d)", e.Status) }

// Is matches an API error by status.
func (e *APIError) Is(target error) bool {
	t, ok := target.(*APIError)
	return ok && t.Status == e.Status
}

// NetworkError wraps a transport or response read failure.
type NetworkError struct{ Err error }

func (e *NetworkError) Error() string { return e.Err.Error() }
func (e *NetworkError) Unwrap() error { return e.Err }

func validID(id string) bool {
	_, err := hex.DecodeString(id)
	return len(id) == 32 && err == nil && strings.ToLower(id) == id
}
func (k Key) valid() bool {
	return validID(k.ID) && k.Name != "" && (k.Scope == Read || k.Scope == Write)
}

// Taxpayer is a registry entry. Missing address and condition values are nil.
type Taxpayer struct {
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

// Lookup returns the taxpayer registered under an eleven-digit RUC.
func (c *Client) Lookup(ctx context.Context, ruc string) (Taxpayer, error) {
	if len(ruc) != 11 || strings.Trim(ruc, "0123456789") != "" {
		return Taxpayer{}, errors.New("invalid RUC")
	}
	var data json.RawMessage
	if err := c.do(ctx, "GET", "/v1/ruc/"+ruc, nil, 200, &data); err != nil {
		return Taxpayer{}, err
	}
	var taxpayer Taxpayer
	if json.Unmarshal(data, &taxpayer) != nil || taxpayer.RUC != ruc || taxpayer.Name == "" || taxpayer.Status == "" {
		return Taxpayer{}, &APIError{200}
	}
	// A missing property is invalid even when its value may be null.
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return Taxpayer{}, &APIError{200}
	}
	for _, field := range []string{
		"ruc", "name", "status", "condition", "ubigeo", "street_type", "street_name",
		"zone_code", "zone_type",
		"number", "interior", "lot", "apartment", "block", "kilometer",
	} {
		if fields[field] == nil {
			return Taxpayer{}, &APIError{200}
		}
	}
	return taxpayer, nil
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

// Sync is the state of a registry sync.
type Sync struct {
	Status    SyncStatus `json:"status"`
	StartedAt time.Time  `json:"started_at"`
	// FinishedAt is nil while the sync is running.
	FinishedAt *time.Time `json:"finished_at"`
	// RowsLoaded is 0 unless this sync replaced the data.
	RowsLoaded   int `json:"rows_loaded"`
	RowsRejected int `json:"rows_rejected"`
	// Error is nil unless the sync failed.
	Error *string `json:"error"`
}

func (s Sync) valid() bool {
	switch s.Status {
	case SyncRunning, SyncSucceeded, SyncUnchanged, SyncFailed:
		return !s.StartedAt.IsZero() && (s.FinishedAt == nil) == (s.Status == SyncRunning)
	}
	return false
}

// StartSync starts a sync in the background. It needs a key with the Write scope
// and fails with status 409 if a sync is already running. It never retries.
func (c *Client) StartSync(ctx context.Context) (Sync, error) {
	return c.sync(ctx, "POST", "/v1/syncs", 202)
}

// LatestSync returns the running or most recent sync. It fails with status 404 if
// there has been none.
func (c *Client) LatestSync(ctx context.Context) (Sync, error) {
	return c.sync(ctx, "GET", "/v1/syncs/latest", 200)
}

func (c *Client) sync(ctx context.Context, method, path string, status int) (Sync, error) {
	var result Sync
	if err := c.do(ctx, method, path, nil, status, &result); err != nil {
		return Sync{}, err
	}
	if !result.valid() {
		return Sync{}, &APIError{status}
	}
	return result, nil
}

// CreateKey returns the secret once. It never retries the POST.
func (c *Client) CreateKey(ctx context.Context, name string, scope Scope) (CreatedKey, error) {
	body, err := json.Marshal(map[string]string{"name": name, "scope": string(scope)})
	if err != nil {
		return CreatedKey{}, err
	}
	var result CreatedKey
	if err = c.do(ctx, "POST", "/v1/keys", body, 201, &result); err != nil {
		return CreatedKey{}, err
	}
	if !result.valid() || result.Secret == "" {
		return CreatedKey{}, &APIError{201}
	}
	return result, nil
}

// ListKeys returns active keys without secrets.
func (c *Client) ListKeys(ctx context.Context) ([]Key, error) {
	var list []Key
	if err := c.do(ctx, "GET", "/v1/keys", nil, 200, &list); err != nil {
		return nil, err
	}
	if list == nil {
		return nil, &APIError{200}
	}
	for _, k := range list {
		if !k.valid() {
			return nil, &APIError{200}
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
	for attempt := 0; ; attempt++ {
		wait, err := c.attempt(ctx, method, path, body, status, out)
		if err == nil || method == "POST" || attempt == 2 || wait < 0 {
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
		return -1, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return 0, &NetworkError{err}
	}
	defer res.Body.Close()
	if res.StatusCode != status {
		wait := time.Duration(-1)
		if res.StatusCode == 429 || res.StatusCode >= 500 && res.StatusCode < 600 {
			wait = 0
			raw := res.Header.Get("Retry-After")
			if seconds, err := strconv.ParseUint(raw, 10, 32); err == nil {
				wait = time.Duration(seconds) * time.Second
			} else if date, err := http.ParseTime(raw); err == nil {
				wait = max(0, time.Until(date))
			}
			if wait > c.timeout {
				wait = -1
			}
		}
		return wait, &APIError{res.StatusCode}
	}
	if out != nil {
		data, err := io.ReadAll(res.Body)
		if err != nil {
			return 0, &NetworkError{err}
		}
		if json.Unmarshal(data, out) != nil {
			return -1, &APIError{status}
		}
	}
	return 0, nil
}
