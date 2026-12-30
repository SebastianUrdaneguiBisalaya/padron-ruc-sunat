package peruruc

import (
	"context"
	"encoding/json"
	"net/url"
	"strconv"
	"time"
)

// SyncActor identifies the trigger of a run.
type SyncActor struct {
	Source   string `json:"source"`
	Identity string `json:"identity"`
	Name     string `json:"name"`
}

// SyncEntry records a sync and its trigger.
type SyncEntry struct {
	Sync
	Actor SyncActor `json:"actor"`
}

// SyncPage lists runs from newest to oldest.
type SyncPage struct {
	Items []SyncEntry
	Total int
}

// ListSyncsOptions filters by inclusive YYYY-MM-DD start dates in Lima.
type ListSyncsOptions struct {
	From, To      string
	Limit, Offset int
}

// SyncSchedule describes the active cron expression and next occurrence.
type SyncSchedule struct {
	Expression string    `json:"expression"`
	Timezone   string    `json:"timezone"`
	NextRun    time.Time `json:"next_run"`
}

// StartSyncAs starts a sync for a member using the owner key.
func (c *Client) StartSyncAs(ctx context.Context, member string) (Sync, error) {
	body, err := json.Marshal(map[string]string{"member": member})
	if err != nil {
		return Sync{}, err
	}
	return c.sync(ctx, "POST", "/v1/syncs", 202, body)
}

// ListSyncs returns a page of registry runs.
func (c *Client) ListSyncs(ctx context.Context, o ListSyncsOptions) (SyncPage, error) {
	q := url.Values{}
	if o.From != "" {
		q.Set("from", o.From)
	}
	if o.To != "" {
		q.Set("to", o.To)
	}
	if o.Limit != 0 {
		q.Set("limit", strconv.Itoa(o.Limit))
	}
	if o.Offset != 0 {
		q.Set("offset", strconv.Itoa(o.Offset))
	}
	path := "/v1/syncs"
	if len(q) > 0 {
		path += "?" + q.Encode()
	}
	var raw struct {
		Items []json.RawMessage
		Total *int
	}
	if err := c.do(ctx, "GET", path, nil, 200, &raw); err != nil {
		return SyncPage{}, err
	}
	if raw.Items == nil || raw.Total == nil || *raw.Total < len(raw.Items) {
		return SyncPage{}, &APIError{Status: 200}
	}
	page := SyncPage{make([]SyncEntry, len(raw.Items)), *raw.Total}
	for i, data := range raw.Items {
		item := &page.Items[i]
		if json.Unmarshal(data, item) != nil || !item.Sync.decode(data) {
			return SyncPage{}, &APIError{Status: 200}
		}
		switch item.Actor.Source {
		case "startup", "schedule", "member", "api_key":
		default:
			return SyncPage{}, &APIError{Status: 200}
		}
	}
	return page, nil
}

// GetSyncSchedule reads the active schedule.
func (c *Client) GetSyncSchedule(ctx context.Context) (SyncSchedule, error) {
	return c.schedule(ctx, "GET", nil)
}

// UpdateSyncSchedule replaces the active schedule. It needs the write scope.
func (c *Client) UpdateSyncSchedule(ctx context.Context, expression, timezone string) (SyncSchedule, error) {
	body, err := json.Marshal(map[string]string{"expression": expression, "timezone": timezone})
	if err != nil {
		return SyncSchedule{}, err
	}
	return c.schedule(ctx, "PUT", body)
}
func (c *Client) schedule(ctx context.Context, method string, body []byte) (SyncSchedule, error) {
	var plan SyncSchedule
	if err := c.do(ctx, method, "/v1/syncs/schedule", body, 200, &plan); err != nil {
		return SyncSchedule{}, err
	}
	if plan.Expression == "" || plan.Timezone == "" || plan.NextRun.IsZero() {
		return SyncSchedule{}, &APIError{Status: 200}
	}
	return plan, nil
}
