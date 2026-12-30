package peruruc

import (
	"context"
	"errors"
	"net/url"
	"strconv"
	"time"
)

// Usage adds up requests.
type Usage struct {
	// Requests counts all of them.
	Requests int64 `json:"requests"`
	// Errors counts the ones that failed. A RUC that is not in the registry is not a failure.
	Errors int64 `json:"errors"`
	// RUCs counts the well-formed ones looked up, without lists and searches.
	RUCs int64 `json:"rucs"`
	// AverageLatencyMS is in milliseconds, and nil without requests.
	AverageLatencyMS *float64 `json:"average_latency_ms"`
}

func (u Usage) valid() bool {
	return u.Requests >= 0 && u.Errors >= 0 && u.RUCs >= 0 && (u.AverageLatencyMS == nil) == (u.Requests == 0)
}

// KeyUsage is the usage of a key, active or revoked.
type KeyUsage struct {
	// Key contains the public metadata.
	Key Key `json:"key"`
	// Usage has the totals of the range.
	Usage
}

// UsagePage is the usage of some keys, in creation order.
type UsagePage struct {
	// Items are the keys of this page.
	Items []KeyUsage `json:"items"`
	// Count is the number of items in this page.
	Count int `json:"count"`
	// Total is the number of keys in all the pages.
	Total int `json:"total"`
}

// OperationUsage is the usage of an operation, such as lookup or search.
type OperationUsage struct {
	// Operation is its name.
	Operation string `json:"operation"`
	// Usage has the totals of the range.
	Usage
}

// UsagePoint is the usage in a day or an hour.
type UsagePoint struct {
	// Start is when the day or the hour begins.
	Start time.Time `json:"start"`
	// Usage has the totals of the day or the hour.
	Usage
}

// KeyUsageDetail is the usage of a key over time.
type KeyUsageDetail struct {
	// KeyUsage has the key and the totals of the range.
	KeyUsage
	// Operations has only those with requests.
	Operations []OperationUsage `json:"operations"`
	// Points has every day or hour of the range in order, also those without requests.
	Points []UsagePoint `json:"points"`
}

// UsageRange selects up to 12 months. The zero value is the last 30 days in UTC.
type UsageRange struct {
	// From is the first day, such as 2026-12-01. If empty, it is 29 days before the last one.
	From string
	// To is the last day, which is included. If empty, it is today.
	To string
	// TimeZone is the IANA name of the zone of the days. If empty, it is UTC.
	TimeZone string
}

func (r UsageRange) query() url.Values {
	query := url.Values{}
	for name, value := range map[string]string{"from": r.From, "to": r.To, "timezone": r.TimeZone} {
		if value != "" {
			query.Set(name, value)
		}
	}
	return query
}

// UsageOptions selects a page of the usage of the keys. The zero value is the first page.
type UsageOptions struct {
	// UsageRange selects the days.
	UsageRange
	// Owner, if not empty, returns only the keys with exactly this owner.
	Owner string
	// Limit is the number of items per page, from 1 to 100. Zero means 50.
	Limit int
	// Offset is how many keys to skip.
	Offset int
}

// ListUsage returns a page of the keys, active and revoked, with their usage. It needs the
// owner key, and returns an APIError with the code invalid_query for invalid options.
func (c *Client) ListUsage(ctx context.Context, opts UsageOptions) (UsagePage, error) {
	query := opts.query()
	if opts.Owner != "" {
		query.Set("owner", opts.Owner)
	}
	if opts.Limit != 0 {
		query.Set("limit", strconv.Itoa(opts.Limit))
	}
	if opts.Offset != 0 {
		query.Set("offset", strconv.Itoa(opts.Offset))
	}
	var page UsagePage
	if err := c.do(ctx, "GET", "/v1/usage?"+query.Encode(), nil, 200, &page); err != nil {
		return UsagePage{}, err
	}
	valid := page.Items != nil && page.Count == len(page.Items) && page.Total >= 0
	for _, item := range page.Items {
		valid = valid && item.Key.valid() && item.valid()
	}
	if !valid {
		return UsagePage{}, &APIError{Status: 200}
	}
	return page, nil
}

// UsageInterval is the size of each point of the usage of a key.
type UsageInterval string

const (
	// Daily has one point for each day.
	Daily UsageInterval = "day"
	// Hourly has one point for each hour, in ranges of up to 31 days.
	Hourly UsageInterval = "hour"
)

// KeyUsageOptions selects the usage of a key. The zero value is the last 30 days by day.
type KeyUsageOptions struct {
	// UsageRange selects the days.
	UsageRange
	// Interval is the size of each point. If empty, it is Daily.
	Interval UsageInterval
}

// KeyUsage returns the usage of a key over time. It needs the owner key. Its error matches
// ErrNotFound if there is no such key, or if it was revoked more than 12 months ago.
func (c *Client) KeyUsage(ctx context.Context, id string, opts KeyUsageOptions) (KeyUsageDetail, error) {
	if !validID(id) {
		return KeyUsageDetail{}, errors.New("invalid key ID")
	}
	query := opts.query()
	if opts.Interval != "" {
		query.Set("interval", string(opts.Interval))
	}
	var usage KeyUsageDetail
	if err := c.do(ctx, "GET", "/v1/usage/"+id+"?"+query.Encode(), nil, 200, &usage); err != nil {
		return KeyUsageDetail{}, err
	}
	valid := usage.Key.ID == id && usage.Key.valid() && usage.valid() && usage.Operations != nil && usage.Points != nil
	for _, item := range usage.Operations {
		valid = valid && item.Operation != "" && item.valid()
	}
	for _, item := range usage.Points {
		valid = valid && !item.Start.IsZero() && item.valid()
	}
	if !valid {
		return KeyUsageDetail{}, &APIError{Status: 200}
	}
	return usage, nil
}
