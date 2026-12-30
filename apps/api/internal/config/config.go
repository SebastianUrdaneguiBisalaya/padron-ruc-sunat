// Package config loads the API configuration from environment variables.
package config

import (
	"cmp"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // Keep IANA zones available in minimal images.

	"github.com/go-playground/validator/v10"
	"github.com/robfig/cron/v3"
)

var validate = validator.New(validator.WithRequiredStructEnabled())

// Config holds every runtime setting of the API.
type Config struct {
	Port         int `validate:"min=1,max=65535"`
	DatabasePath string
	// SyncWorkers is how many goroutines parse the padrón during a sync.
	SyncWorkers    int `validate:"min=1,max=64"`
	SyncExpression string
	SyncSchedule   cron.Schedule
	SyncTimezone   *time.Location
	// AdminKey is the owner key. It must never be logged.
	AdminKey string
}

// Load reads the configuration through getenv, usually os.Getenv.
func Load(getenv func(string) string) (Config, error) {
	cfg := Config{Port: 8080, DatabasePath: "padron.db", SyncWorkers: 4}
	if raw := getenv("DATABASE_URL"); raw != "" {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme != "file" || u.Host != "" || u.User != nil ||
			strings.ContainsAny(raw, "?#") {
			return Config{}, fmt.Errorf("DATABASE_URL must be a local file URL")
		}
		path := u.Path
		if u.Opaque != "" {
			path, err = url.PathUnescape(u.Opaque)
		}
		if err != nil || path == "" || strings.HasPrefix(path, "//") ||
			strings.HasSuffix(path, "/") || strings.ContainsRune(path, 0) || path == ":memory:" {
			return Config{}, fmt.Errorf("DATABASE_URL must name a local file")
		}
		cfg.DatabasePath = path
	}

	if err := setInt(getenv, "PORT", &cfg.Port); err != nil {
		return Config{}, err
	}
	if err := setInt(getenv, "SYNC_WORKERS", &cfg.SyncWorkers); err != nil {
		return Config{}, err
	}
	zone := cmp.Or(getenv("SYNC_TIMEZONE"), "America/Lima")
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return Config{}, fmt.Errorf("invalid SYNC_TIMEZONE %q: %w", zone, err)
	}
	cfg.SyncTimezone = loc
	spec := cmp.Or(getenv("SYNC_SCHEDULE"), "0 6 * * *")
	cfg.SyncExpression = spec
	cfg.SyncSchedule, err = ParseSchedule(spec, loc)
	if err != nil {
		return Config{}, fmt.Errorf("invalid SYNC_SCHEDULE %q: %w", spec, err)
	}
	if err := validate.Struct(cfg); err != nil {
		return Config{}, fmt.Errorf("validate config: %w", err)
	}
	cfg.AdminKey = getenv("API_ADMIN_KEY")
	if validate.Var(cfg.AdminKey, "min=32,printascii") != nil || strings.Contains(cfg.AdminKey, " ") {
		return Config{}, fmt.Errorf("API_ADMIN_KEY must contain at least 32 printable ASCII characters without spaces")
	}
	return cfg, nil
}

func ParseSchedule(spec string, loc *time.Location) (cron.Schedule, error) {
	// The parser handles TZ prefixes even with descriptors disabled, and
	// slices past the end of a prefix without a following space.
	if strings.Contains(spec, "=") {
		return nil, fmt.Errorf("set the time zone only in SYNC_TIMEZONE")
	}
	fields := strings.Fields(spec)
	if len(fields) != 5 {
		return nil, fmt.Errorf("expected five cron fields (minute hour day month weekday)")
	}
	for _, field := range fields {
		if strings.ContainsAny(field, "?+") || strings.Contains(field, "*-") ||
			strings.HasPrefix(field, ",") || strings.HasSuffix(field, ",") || strings.Contains(field, ",,") {
			return nil, fmt.Errorf("invalid cron field %q", field)
		}
	}
	parser := cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow)
	schedule, err := parser.Parse(spec)
	if err != nil {
		return nil, err
	}
	if schedule.Next(time.Now().In(loc)).IsZero() {
		return nil, fmt.Errorf("no matching date in the next five years")
	}
	return schedule, nil
}

// setInt overwrites target when the variable has a value.
func setInt(getenv func(string) string, name string, target *int) error {
	raw := getenv(name)
	if raw == "" {
		return nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fmt.Errorf("invalid %s %q", name, raw)
	}
	*target = value
	return nil
}
