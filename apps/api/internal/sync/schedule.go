package sync

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/robfig/cron/v3"
)

// Schedule runs until cancellation and waits for all calls to run to return.
// Job.Run arbitrates overlaps with both startup and scheduled syncs.
func Schedule(ctx context.Context, schedule cron.Schedule, zone *time.Location, hasData bool, run func(context.Context) error) {
	trigger := func() {
		// A tick can arrive while the scheduler is stopping.
		if ctx.Err() != nil {
			return
		}
		err := run(ctx)
		switch {
		case err == nil:
		case errors.Is(err, ErrRunning):
			slog.InfoContext(ctx, "sync skipped", "reason", err)
		case errors.Is(err, context.Canceled) && ctx.Err() != nil:
			slog.InfoContext(ctx, "sync canceled")
		default:
			slog.ErrorContext(ctx, "sync failed", "error", err)
		}
	}

	c := cron.New(cron.WithLocation(zone))
	c.Schedule(schedule, cron.FuncJob(trigger))
	c.Start()
	if !hasData {
		trigger()
	}
	<-ctx.Done()
	<-c.Stop().Done()
}
