package keys

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func listClients(t *testing.T, s *Store, owner string) []MCPClient {
	t.Helper()
	items, total, err := s.ListClients(t.Context(), owner, 100, 0)
	if err != nil || total != len(items) || items == nil {
		t.Fatalf("clients: %+v, total %d, %v", items, total, err)
	}
	return items
}

func TestClients(t *testing.T) {
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	ana, _ := create(t, s, "ana")
	shared, _ := create(t, s, "")
	s.RecordClient(ana.ID, "assistant", "1.0")
	if got := listClients(t, s, ""); len(got) != 1 || got[0].Name != "assistant" || got[0].Key.ID != ana.ID || !got[0].At.Equal(start.Truncate(time.Second)) {
		t.Fatalf("clients = %+v", got)
	}
	c.set(start.Add(time.Minute))
	s.RecordClient(shared.ID, "", "")
	c.set(start.Add(2 * time.Minute))
	s.RecordClient(ana.ID, "assistant", "2.0") // the same client, updated
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if s.flush(ctx) == nil { // it stays pending
		t.Fatal("expected a failed flush")
	}
	got := listClients(t, s, "")
	if len(got) != 2 || got[0].Version != "2.0" || !got[0].At.Equal(start.Add(2*time.Minute)) || got[1].Name != "" || got[1].Key.ID != shared.ID {
		t.Errorf("clients = %+v", got)
	}
	if got := listClients(t, s, "ana"); len(got) != 1 || got[0].Key.Owner != "ana" {
		t.Errorf("clients of an owner = %+v", got)
	}
	if page, total, err := s.ListClients(t.Context(), "", 1, 1); err != nil || total != 2 || len(page) != 1 || page[0].Key.ID != shared.ID {
		t.Errorf("page = %+v, %d, %v", page, total, err)
	}

	c.set(start.AddDate(1, 0, 3))
	listClients(t, s, "") // its flush deletes the old ones
	if got := listClients(t, s, ""); len(got) != 0 {
		t.Errorf("old clients are kept: %+v", got)
	}
}

func TestClientsAreUntrusted(t *testing.T) {
	s, c := open(t, filepath.Join(t.TempDir(), "live.db"))
	key, _ := create(t, s, "")
	other, _ := create(t, s, "")
	s.RecordClient(other.ID, " Mi\u202e aplicación\x00\n🙂 ", strings.Repeat("ñ", 500))
	if got := listClients(t, s, ""); got[0].Name != "Mi aplicación🙂" || got[0].Version != strings.Repeat("ñ", maxClientText) {
		t.Errorf("client = %+v", got[0])
	}

	// One key cannot fill the memory or the disk, or remove the clients of another key.
	var group sync.WaitGroup
	for worker := range 4 {
		group.Go(func() {
			for i := range 200 {
				s.RecordClient(key.ID, fmt.Sprintf("%d-%d", worker, i), "")
			}
		})
	}
	group.Wait()
	s.mu.Lock()
	if n := len(s.pending.clients[key.ID]); n != maxClients {
		t.Errorf("%d clients in memory", n)
	}
	s.mu.Unlock()
	if got := listClients(t, s, ""); len(got) != maxClients+1 {
		t.Errorf("%d clients", len(got))
	}
	c.set(start.Add(time.Hour))
	s.RecordClient(key.ID, "new", "")
	if got := listClients(t, s, ""); len(got) != maxClients+1 || got[0].Name != "new" {
		t.Errorf("%d clients, the last is %+v", len(got), got[0])
	}
}
