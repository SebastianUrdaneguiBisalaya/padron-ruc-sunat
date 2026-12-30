package sync

import (
	"context"
	"time"

	"github.com/robfig/cron/v3"
)

// Schedule runs until cancellation and waits for all calls to run to return.
// Job.Run arbitrates overlaps with both startup and scheduled syncs.
func Schedule(ctx context.Context, schedule cron.Schedule, zone *time.Location, complete bool, run func(context.Context) error) {
	trigger := func() {
		// A tick can arrive while the scheduler is stopping.
		if ctx.Err() != nil {
			return
		}
		logResult(ctx, run(ctx))
	}

	c := cron.New(cron.WithLocation(zone))
	c.Schedule(schedule, cron.FuncJob(trigger))
	c.Start()
	if !complete {
		trigger()
	}
	<-ctx.Done()
	<-c.Stop().Done()
}
