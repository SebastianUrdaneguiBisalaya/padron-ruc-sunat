package peruruc

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

var (
	// ErrUnauthorized matches HTTP 401 responses.
	ErrUnauthorized = errors.New("unauthorized")
	// ErrForbidden matches HTTP 403 responses.
	ErrForbidden = errors.New("forbidden")
	// ErrNotFound matches a missing taxpayer, key or sync.
	ErrNotFound = errors.New("taxpayer, key or sync not found")
	// ErrInvalidRUC matches local validation failures and invalid_ruc responses.
	ErrInvalidRUC = errors.New("invalid RUC")
)

// APIError reports an unexpected HTTP status or invalid success body.
type APIError struct {
	// Status is the HTTP response status code.
	Status int
	// Code identifies the API error, or is empty without a valid error body.
	Code string
	// Message is the API's explanation, or is empty without a valid error body.
	Message string
}

// Error includes the code and message of the API, if any.
func (e *APIError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("API error (HTTP %d, %s): %s", e.Status, e.Code, e.Message)
	}
	return fmt.Sprintf("unexpected API response (HTTP %d)", e.Status)
}

// Is matches a sentinel error or another APIError with the same status.
func (e *APIError) Is(target error) bool {
	switch target {
	case ErrUnauthorized:
		return e.Status == 401
	case ErrForbidden:
		return e.Status == 403
	case ErrNotFound:
		return e.Status == 404 && (e.Code == "ruc_not_found" || e.Code == "sync_not_found" || e.Code == "key_not_found")
	case ErrInvalidRUC:
		return e.Status == 400 && e.Code == "invalid_ruc"
	}
	t, ok := target.(*APIError)
	return ok && t != nil && t.Status == e.Status
}

func (c *Client) responseError(res *http.Response) error {
	const limit = 16 << 10
	api := &APIError{Status: res.StatusCode}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	var body struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Secret  string `json:"secret"`
	}
	if err != nil || len(data) > limit || json.Unmarshal(data, &body) != nil || body.Code == "" || body.Message == "" {
		return api
	}
	for _, secret := range []string{*c.token, body.Secret} {
		if secret != "" {
			body.Code = strings.ReplaceAll(body.Code, secret, "[redacted]")
			body.Message = strings.ReplaceAll(body.Message, secret, "[redacted]")
		}
	}
	api.Code, api.Message = body.Code, body.Message
	return api
}

// NetworkError wraps a transport or response read failure.
type NetworkError struct {
	// Err is the underlying error.
	Err error
}

// Error includes the cause, which never contains the API key.
func (e *NetworkError) Error() string { return fmt.Sprintf("network request failed: %v", e.Err) }

// Unwrap exposes the original failure to errors.Is and errors.As.
func (e *NetworkError) Unwrap() error { return e.Err }
