package sync

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/robfig/cron/v3"

	"github.com/SebastianUrdaneguiBisalaya/peru-ruc-lookup/apps/api/internal/config"
)

type Plan struct {
	Expression string    `json:"expression"`
	Timezone   string    `json:"timezone"`
	NextRun    time.Time `json:"next_run"`
}

var ErrSchedule = errors.New("invalid schedule")

type Scheduler struct {
	*Journal
	mu         sync.Mutex
	expression string
	zone       *time.Location
	spec       cron.Schedule
	changed    chan struct{}
}

func (h *Journal) Scheduler(ctx context.Context, cfg config.Config) (*Scheduler, error) {
	s := &Scheduler{
		Journal:    h,
		expression: cfg.SyncExpression,
		zone:       cfg.SyncTimezone,
		spec:       cfg.SyncSchedule,
		changed:    make(chan struct{}, 1),
	}
	expr, zone, err := h.override(ctx)
	if err != nil {
		return nil, err
	}
	if expr != "" {
		s.expression = expr
		s.zone, err = time.LoadLocation(zone)
		if err != nil {
			return nil, err
		}
		s.spec, err = config.ParseSchedule(expr, s.zone)
		if err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Scheduler) Current() Plan {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.current()
}

func (s *Scheduler) current() Plan {
	return Plan{s.expression, s.zone.String(), s.spec.Next(time.Now().In(s.zone)).UTC()}
}

func (s *Scheduler) Change(ctx context.Context, expr, zone string) (Plan, error) {
	loc, err := time.LoadLocation(zone)
	if zone == "" || err != nil {
		return Plan{}, ErrSchedule
	}
	spec, err := config.ParseSchedule(expr, loc)
	if err != nil {
		return Plan{}, ErrSchedule
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err = s.db.ExecContext(ctx, "INSERT OR REPLACE INTO schedule VALUES(1,?,?)", expr, zone); err != nil {
		return Plan{}, err
	}
	s.expression, s.zone, s.spec = expr, loc, spec
	select {
	case s.changed <- struct{}{}:
	default:
	}
	return s.current(), nil
}

// Run owns every callback. Resetting the timer leaves active jobs alone.
func (s *Scheduler) Run(ctx context.Context, complete bool, run func(context.Context, Actor) error) {
	var jobs sync.WaitGroup
	defer jobs.Wait()
	trigger := func(source string) {
		jobs.Go(func() {
			if ctx.Err() == nil {
				logResult(ctx, run(ctx, Actor{Source: source}))
			}
		})
	}
	if !complete {
		trigger("startup")
	}
	for ctx.Err() == nil {
		plan := s.Current()
		timer := time.NewTimer(time.Until(plan.NextRun))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-s.changed:
			timer.Stop()
		case <-timer.C:
			s.mu.Lock()
			if plan.Expression == s.expression && plan.Timezone == s.zone.String() {
				trigger("schedule")
			}
			s.mu.Unlock()
		}
	}
}
