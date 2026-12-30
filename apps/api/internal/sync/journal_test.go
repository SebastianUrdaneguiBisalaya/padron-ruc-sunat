package sync

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/config"
	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/download"
)

func TestJournalRestart(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "registry.db")
	cfg, err := config.Load(func(k string) string {
		if k == "API_ADMIN_KEY" {
			return strings.Repeat("x", 32)
		}
		return ""
	})
	if err != nil {
		t.Fatal(err)
	}
	store := openStore(t, path)
	open := func() (*Job, *Scheduler) {
		j := newJob(t, store, path)
		h, err := j.OpenJournal(ctx, path)
		if err != nil {
			t.Fatal(err)
		}
		s, err := h.Scheduler(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		return j, s
	}
	j, s := open()
	if s.Current().Expression != "0 6 * * *" {
		t.Fatal(s.Current())
	}
	started, release := make(chan struct{}), make(chan struct{})
	j.downloader = downloaderFunc(func(context.Context, download.Version) ([]byte, download.Version, error) {
		close(started)
		<-release
		return nil, download.Version{}, download.ErrUnchanged
	})
	actor := Actor{Source: "api_key", Identity: "id", Name: "old key"}
	first, err := j.StartAs(ctx, actor)
	if err != nil {
		t.Fatal(err)
	}
	<-started
	if _, err := s.Change(ctx, "15 3 * * *", "UTC"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Change(ctx, "0 0 31 2 *", "UTC"); !errors.Is(err, ErrSchedule) {
		t.Fatal(err)
	}
	if err := j.Run(ctx); !errors.Is(err, ErrRunning) {
		t.Fatal(err)
	}
	close(release)
	j.Wait()
	j.downloader = downloaderFunc(func(context.Context, download.Version) ([]byte, download.Version, error) {
		return nil, download.Version{}, errors.New("offline")
	})
	if err := j.Run(ctx); err == nil {
		t.Fatal("expected failure")
	}
	interrupted, err := j.begin(ctx, Actor{Source: "startup"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	_, s = open()
	defer s.Close()
	if p := s.Current(); p.Expression != "15 3 * * *" || p.Timezone != "UTC" || p.NextRun.Hour() != 3 {
		t.Fatal(p)
	}
	states, total, err := s.History(ctx, first.StartedAt, time.Now().Add(time.Hour), 2, 0)
	if err != nil || total != 3 || len(states) != 2 || states[0].Status != StatusFailed || states[0].Error != errInterrupted.Error() || states[1].Status != StatusFailed {
		t.Fatal(states, total, err)
	}
	states, total, err = s.History(ctx, first.StartedAt, interrupted.StartedAt, 1, 1)
	if err != nil || total != 2 || len(states) != 1 || states[0].Actor != actor || states[0].Status != StatusUnchanged {
		t.Fatal(states, total, err)
	}
}
