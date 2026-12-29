package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"time"

	"github.com/SebastianUrdaneguiBisalaya/padron-ruc-sunat/apps/api/internal/benchmark"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	ctx, cancel := context.WithTimeout(ctx, 25*time.Minute)
	err := benchmark.Run(ctx, os.Getenv("BENCH_ZIP"), os.Getenv("BENCH_HARDWARE"))
	cancel()
	stop()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
