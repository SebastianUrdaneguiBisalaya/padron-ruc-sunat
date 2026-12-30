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
				go Schedule(ctx, spec, zone, tt.complete, func(context.Context) error {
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
					Schedule(ctx, spec, time.UTC, tt.complete, func(ctx context.Context) error {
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
	Schedule(ctx, spec, time.UTC, false, func(context.Context) error {
		t.Error("started after cancellation")
		return nil
	})
}
