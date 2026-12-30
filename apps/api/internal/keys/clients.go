package keys

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"
	"unicode"
)

const (
	// maxClients is how many MCP clients each key remembers: the last ones that used it.
	maxClients = 20
	// maxClientText is how many characters of a name or a version are kept.
	maxClientText = 100
)

// ClientUse is what the MCP client with some name last did with a key.
type ClientUse struct {
	Version string
	At      time.Time
}

// MCPClient is an MCP client that used a key. It declares its own name and version, so
// they prove nothing. They are empty if it did not.
type MCPClient struct {
	Name string
	ClientUse
	Key Key
}

// RecordClient notes that an MCP client used a key.
func (s *Store) RecordClient(id, name, version string) {
	use := ClientUse{cleanText(version), s.now()}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.pending.addClient(id, cleanText(name), use)
}

// addClient ignores new names once there are too many, until the next flush.
func (p pending) addClient(id, name string, use ClientUse) {
	clients := p.clients[id]
	if clients == nil {
		clients = map[string]ClientUse{}
		p.clients[id] = clients
	}
	last, known := clients[name]
	if (known || len(clients) < maxClients) && !use.At.Before(last.At) {
		clients[name] = use
	}
}

// cleanText keeps the printable characters of a text that anybody may have written.
func cleanText(text string) string {
	var out strings.Builder
	count := 0
	for _, r := range strings.TrimSpace(text) {
		if count == maxClientText {
			break
		}
		if unicode.IsPrint(r) && r != unicode.ReplacementChar {
			out.WriteRune(r)
			count++
		}
	}
	return strings.TrimSpace(out.String())
}

func saveClients(ctx context.Context, tx *sql.Tx, id string, clients map[string]ClientUse) error {
	for name, use := range clients {
		if _, err := tx.ExecContext(ctx, `INSERT INTO mcp_clients (key_id,client,version,used_at) VALUES (?,?,?,?)
			ON CONFLICT DO UPDATE SET version=excluded.version, used_at=excluded.used_at`,
			id, name, use.Version, use.At.Unix()); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `DELETE FROM mcp_clients WHERE key_id=?1 AND client NOT IN
		(SELECT client FROM mcp_clients WHERE key_id=?1 ORDER BY used_at DESC, client LIMIT ?2)`, id, maxClients)
	return err
}

// ListClients returns a page of the MCP clients, from the last to the first that used its
// key, and how many there are. An owner that is not empty leaves only those of its keys.
func (s *Store) ListClients(ctx context.Context, owner string, limit, offset int) ([]MCPClient, int, error) {
	if err := s.flush(ctx); err != nil {
		return nil, 0, fmt.Errorf("save clients: %w", err)
	}
	const from = " FROM mcp_clients JOIN api_keys ON id=key_id WHERE ?1='' OR owner=?1"
	var total int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*)"+from, owner).Scan(&total); err != nil {
		return nil, 0, fmt.Errorf("count clients: %w", err)
	}
	rows, err := s.db.QueryContext(ctx, "SELECT "+keyColumns+",client,version,used_at"+from+
		" ORDER BY used_at DESC, key_id, client LIMIT ?2 OFFSET ?3", owner, limit, offset)
	if err != nil {
		return nil, 0, fmt.Errorf("list clients: %w", err)
	}
	defer rows.Close()
	out := []MCPClient{}
	for rows.Next() {
		var item MCPClient
		var used int64
		item.Key, err = scanKey(rows, &item.Name, &item.Version, &used)
		if err != nil {
			return nil, 0, fmt.Errorf("list clients: %w", err)
		}
		item.At = time.Unix(used, 0).UTC()
		out = append(out, item)
	}
	return out, total, rows.Err()
}
