package config

import (
	"strings"
	"testing"
)

func TestDatabaseURL(t *testing.T) {
	for _, tt := range []struct{ raw, path string }{
		{"", "padron.db"},
		{"file:/data/padron.db", "/data/padron.db"},
		{"file:///data/my%20file.db", "/data/my file.db"},
		{"file:local.db", "local.db"},
		{"file:", ""},
		{"file::memory:", ""},
		{"file://secret@host/db", ""},
		{"file:/data/db?token=secret", ""},
		{"libsql://host/db?token=secret", ""},
		{"https://secret%", ""},
	} {
		t.Run(tt.raw, func(t *testing.T) {
			cfg, err := Load(func(key string) string {
				return map[string]string{"DATABASE_URL": tt.raw, "API_ADMIN_KEY": strings.Repeat("a", 32)}[key]
			})
			if tt.path == "" {
				if err == nil || !strings.Contains(err.Error(), "DATABASE_URL") || strings.Contains(err.Error(), "secret") {
					t.Fatalf("unexpected error: %v", err)
				}
			} else if err != nil || cfg.DatabasePath != tt.path {
				t.Fatalf("path = %q, %v", cfg.DatabasePath, err)
			}
		})
	}
}

func TestLoad(t *testing.T) {
	tests := []struct {
		name    string
		port    string
		want    int
		wantErr bool
	}{
		{name: "default", port: "", want: 8080},
		{name: "custom", port: "9000", want: 9000},
		{name: "not a number", port: "abc", wantErr: true},
		{name: "out of range", port: "70000", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg, err := Load(func(key string) string {
				return map[string]string{"PORT": tt.port, "API_ADMIN_KEY": strings.Repeat("a", 32)}[key]
			})
			if (err != nil) != tt.wantErr {
				t.Fatalf("Load() error = %v, wantErr %v", err, tt.wantErr)
			}
			if cfg.Port != tt.want {
				t.Errorf("Port = %d, want %d", cfg.Port, tt.want)
			}
		})
	}
}

func TestAdminKey(t *testing.T) {
	for _, secret := range []string{"", strings.Repeat("s", 31), strings.Repeat(" ", 32)} {
		_, err := Load(func(key string) string {
			if key == "API_ADMIN_KEY" {
				return secret
			}
			return ""
		})
		if err == nil || !strings.Contains(err.Error(), "API_ADMIN_KEY") || (secret != "" && strings.Contains(err.Error(), secret)) {
			t.Fatalf("unexpected error: %v", err)
		}
	}
}

func TestSyncWorkers(t *testing.T) {
	for _, tt := range []struct {
		raw     string
		want    int
		wantErr bool
	}{
		{raw: "", want: 4},
		{raw: "8", want: 8},
		{raw: "0", wantErr: true},
		{raw: "65", wantErr: true},
		{raw: "many", wantErr: true},
	} {
		t.Run(tt.raw, func(t *testing.T) {
			cfg, err := Load(func(key string) string {
				return map[string]string{"SYNC_WORKERS": tt.raw, "API_ADMIN_KEY": strings.Repeat("a", 32)}[key]
			})
			if (err != nil) != tt.wantErr {
				t.Fatalf("Load() error = %v, wantErr %v", err, tt.wantErr)
			}
			if cfg.SyncWorkers != tt.want {
				t.Errorf("SyncWorkers = %d, want %d", cfg.SyncWorkers, tt.want)
			}
		})
	}
}
