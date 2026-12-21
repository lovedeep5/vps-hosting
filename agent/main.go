// The agent on every customer server. It only connects outwards: it registers once with a one-time token, then asks
// the control plane every few seconds what should be running, makes it so, and reports how the server is doing.
package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"
)

const version = "0.3.0"

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	api := os.Getenv("API_URL")
	if api == "" {
		log.Fatal("API_URL is not set")
	}
	a := newAgent(api, os.Getenv("REGISTRATION_TOKEN"), env("STATE_DIR", "/var/lib/vps-agent"), env("APP_DIR", "/opt/app"))
	for {
		wait, err := a.step(ctx)
		if err != nil {
			log.Print(err)
		}
		select {
		case <-ctx.Done():
			return
		case <-a.wake: // an install finished: say so straight away
		case <-time.After(wait):
		}
	}
}
