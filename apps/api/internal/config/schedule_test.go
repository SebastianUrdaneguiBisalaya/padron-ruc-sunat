package config

import (
	"strings"
	"testing"
	"time"
)

func TestSyncSchedule(t *testing.T) {
	// Monday, before 06:00 in Lima.
	now := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	for _, tt := range []struct {
		spec, zone string
		want       time.Duration
	}{
		{"", "", time.Hour},
		{"0 */8 * * *", "UTC", 6 * time.Hour},
		{"0 6 * * 1,4", "America/Lima", time.Hour},
		{"30 6 * * MON,THU", "Asia/Tokyo", 59*time.Hour + 30*time.Minute},
	} {
		t.Run(tt.spec, func(t *testing.T) {
			env := map[string]string{
				"SYNC_SCHEDULE": tt.spec, "SYNC_TIMEZONE": tt.zone, "API_ADMIN_KEY": strings.Repeat("a", 32),
			}
			cfg, err := Load(func(k string) string { return env[k] })
			if err != nil {
				t.Fatal(err)
			}
			if got := cfg.SyncSchedule.Next(now.In(cfg.SyncTimezone)).Sub(now); got != tt.want {
				t.Fatalf("next sync in %v, want %v", got, tt.want)
			}
		})
	}
}

func TestInvalidSyncSchedule(t *testing.T) {
	for _, spec := range []string{
		"   ", "0 * * *", "0 0 6 * * *", "60 6 * * *", "0 0 31 2 *",
		"@daily", "@every 1h", "TZ=", "CRON_TZ=UTC", "TZ=UTC 0 6 * * *",
		" CRON_TZ=UTC 0 6 * * *", "0 6 ? * *", "0 6 * * 1,,4", "*-5 * * * *",
	} {
		t.Run(spec, func(t *testing.T) {
			_, err := Load(func(k string) string { return map[string]string{"SYNC_SCHEDULE": spec}[k] })
			if err == nil || !strings.Contains(err.Error(), "SYNC_SCHEDULE") {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}
}

func TestInvalidSyncTimezone(t *testing.T) {
	_, err := Load(func(k string) string { return map[string]string{"SYNC_TIMEZONE": "Mars/Lima"}[k] })
	if err == nil || !strings.Contains(err.Error(), "SYNC_TIMEZONE") || !strings.Contains(err.Error(), "Mars/Lima") {
		t.Fatalf("unexpected error: %v", err)
	}
}
