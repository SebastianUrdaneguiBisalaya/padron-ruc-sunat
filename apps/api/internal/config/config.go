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
	AdminKey     string
}

// Load reads the configuration through getenv, usually os.Getenv.
func Load(getenv func(string) string) (Config, error) {
	cfg := Config{Port: 8080, DatabasePath: "padron.db"}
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

	if raw := getenv("PORT"); raw != "" {
		port, err := strconv.Atoi(raw)
		if err != nil {
			return Config{}, fmt.Errorf("invalid PORT %q", raw)
		}
		cfg.Port = port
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
