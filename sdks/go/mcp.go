package peruruc

import (
	"context"
	"net/url"
	"strconv"
	"time"
)

// MCPClient is an MCP client that used a key. It declares its own name and version, so
// they prove nothing about who used the key.
type MCPClient struct {
	// Name is nil if the client did not declare it.
	Name *string `json:"name"`
	// Version is nil if the client did not declare it.
	Version *string `json:"version"`
	// LastUsedAt is when the client last used the key.
	LastUsedAt time.Time `json:"last_used_at"`
	// Key contains the public metadata.
	Key Key `json:"key"`
}

// MCPClientPage has MCP clients, from the last to the first that used its key.
type MCPClientPage struct {
	// Items are the clients of this page.
	Items []MCPClient `json:"items"`
	// Count is the number of items in this page.
	Count int `json:"count"`
	// Total is the number of clients in all the pages.
	Total int `json:"total"`
}

// MCPClientOptions selects a page of the MCP clients. The zero value is the first page.
type MCPClientOptions struct {
	// Owner, if not empty, returns only the clients of the keys with exactly this owner.
	Owner string
	// Limit is the number of items per page, from 1 to 100. Zero means 50.
	Limit int
	// Offset is how many clients to skip.
	Offset int
}

// ListMCPClients returns a page of the MCP clients that used each key. It needs the owner
// key, and returns an APIError with the code invalid_query for invalid options.
func (c *Client) ListMCPClients(ctx context.Context, opts MCPClientOptions) (MCPClientPage, error) {
	query := url.Values{}
	if opts.Owner != "" {
		query.Set("owner", opts.Owner)
	}
	if opts.Limit != 0 {
		query.Set("limit", strconv.Itoa(opts.Limit))
	}
	if opts.Offset != 0 {
		query.Set("offset", strconv.Itoa(opts.Offset))
	}
	var page MCPClientPage
	if err := c.do(ctx, "GET", "/v1/mcp-clients?"+query.Encode(), nil, 200, &page); err != nil {
		return MCPClientPage{}, err
	}
	valid := page.Items != nil && page.Count == len(page.Items) && page.Total >= 0
	for _, item := range page.Items {
		valid = valid && item.Key.valid() && !item.LastUsedAt.IsZero()
	}
	if !valid {
		return MCPClientPage{}, &APIError{Status: 200}
	}
	return page, nil
}
