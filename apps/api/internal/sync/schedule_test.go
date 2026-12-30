package sync

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/robfig/cron/v3"
)

func TestScheduleStartup(t *testing.T) {
	for _, tt := range []struct {
		name     string
		complete bool
		initial  int32
	}{
		{"empty", false, 1},
		{"populated", true, 0},
	} {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				// Fake time starts at midnight UTC.
				zone := time.FixedZone("UTC+05:30", 5*3600+1800)
				spec, err := cron.ParseStandard("31 5 * * *")
				if err != nil {
					t.Fatal(err)
				}
				var calls atomic.Int32
				go runSchedule(ctx, spec, zone, tt.complete, func(context.Context) error {
					calls.Add(1)
					return errors.New("download failed")
				})
				synctest.Wait()
				if calls.Load() != tt.initial {
					t.Fatalf("startup calls = %d", calls.Load())
				}
				time.Sleep(time.Minute)
				synctest.Wait()
				if calls.Load() != tt.initial+1 {
					t.Fatalf("calls after first tick = %d", calls.Load())
				}
			})
		})
	}
}

func TestScheduleShutdown(t *testing.T) {
	for _, tt := range []struct {
		name     string
		complete bool
	}{
		{"initial", false},
		{"scheduled", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(t.Context())
				defer cancel()
				spec, err := cron.ParseStandard("* * * * *")
				if err != nil {
					t.Fatal(err)
				}
				done := make(chan struct{})
				release := make(chan struct{})
				var calls atomic.Int32
				go func() {
					defer close(done)
					runSchedule(ctx, spec, time.UTC, tt.complete, func(ctx context.Context) error {
						if calls.Add(1) > 1 {
							return ErrRunning
						}
						<-ctx.Done()
						<-release
						return ctx.Err()
					})
				}()
				synctest.Wait()
				if tt.complete {
					time.Sleep(time.Minute)
					synctest.Wait()
				}
				time.Sleep(time.Minute)
				synctest.Wait()
				if calls.Load() != 2 {
					t.Errorf("calls including overlap = %d, want 2", calls.Load())
				}
				cancel()
				time.Sleep(time.Minute)
				synctest.Wait()
				select {
				case <-done:
					t.Error("returned before the canceled sync finished")
				default:
				}
				close(release)
				<-done
				if calls.Load() != 2 {
					t.Errorf("extra sync after cancellation: %d calls", calls.Load())
				}
			})
		})
	}
}

func TestScheduleAlreadyCanceled(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	spec, err := cron.ParseStandard("* * * * *")
	if err != nil {
		t.Fatal(err)
	}
	runSchedule(ctx, spec, time.UTC, false, func(context.Context) error {
		t.Error("started after cancellation")
		return nil
	})
}

func runSchedule(ctx context.Context, spec cron.Schedule, zone *time.Location, complete bool, run func(context.Context) error) {
	s := Scheduler{spec: spec, zone: zone}
	s.Run(ctx, complete, func(ctx context.Context, _ Actor) error { return run(ctx) })
}

func TestReplaceLiveSchedule(t *testing.T) {
	path := t.TempDir() + "/registry.db"
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		job := newJob(t, nil, path)
		h, err := job.OpenJournal(ctx, path)
		if err != nil {
			t.Fatal(err)
		}
		defer h.Close()
		spec, err := cron.ParseStandard("1 * * * *")
		if err != nil {
			t.Fatal(err)
		}
		s := Scheduler{Journal: h, spec: spec, expression: "1 * * * *", zone: time.UTC, changed: make(chan struct{}, 1)}
		var calls atomic.Int32
		go s.Run(ctx, true, func(_ context.Context, actor Actor) error {
			if actor.Source != "schedule" {
				t.Error(actor)
			}
			calls.Add(1)
			return nil
		})
		synctest.Wait()
		if _, err := s.Change(ctx, "2 * * * *", "UTC"); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		time.Sleep(time.Minute)
		synctest.Wait()
		if calls.Load() != 0 {
			t.Fatal("old schedule fired")
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if calls.Load() != 1 {
			t.Fatal("new schedule did not fire")
		}
	})
}
