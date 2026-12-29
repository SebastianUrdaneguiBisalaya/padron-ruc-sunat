// Package config loads the API configuration from environment variables.
package config

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"github.com/go-playground/validator/v10"
)

var validate = validator.New(validator.WithRequiredStructEnabled())

// Config holds every runtime setting of the API.
type Config struct {
	Port         int `validate:"min=1,max=65535"`
	DatabasePath string
	// SyncWorkers is how many goroutines parse the padrón during a sync.
	SyncWorkers int `validate:"min=1,max=64"`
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
	if err := validate.Struct(cfg); err != nil {
		return Config{}, fmt.Errorf("validate config: %w", err)
	}
	return cfg, nil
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
