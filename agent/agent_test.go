package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestRegistersOnceThenAppliesWhatItIsTold(t *testing.T) {
	registrations, desired := 0, (*Desired)(nil)
	var last report
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/agent/register":
			registrations++
			json.NewEncoder(w).Encode(map[string]string{"agentToken": "secret-token"})
		case "/agent/heartbeat":
			if r.Header.Get("authorization") != "Bearer secret-token" {
				w.WriteHeader(401)
				return
			}
			json.NewDecoder(r.Body).Decode(&last)
			json.NewEncoder(w).Encode(heartbeatReply{IntervalSeconds: 5, Desired: desired})
		}
	}))
	defer server.Close()

	state, app := t.TempDir(), t.TempDir()
	applies, fail := 0, false
	start := func() *agent {
		a := newAgent(server.URL+"/", "one-time", state, app)
		a.stats = func() Stats { return Stats{MemoryTotalMb: 961} }
		a.compose = func(context.Context, string) error {
			applies++
			if fail {
				return errors.New("no such image")
			}
			return nil
		}
		return a
	}
	a := start()
	// one check-in, then wait for any install it started
	step := func() {
		t.Helper()
		if _, err := a.step(context.Background()); err != nil {
			t.Fatal(err)
		}
		if a.installing != nil {
			<-a.wake
		}
	}

	step()
	if registrations != 1 || applies != 0 || last.Stats.MemoryTotalMb != 961 {
		t.Fatalf("registrations %d, applies %d, report %+v", registrations, applies, last)
	}
	desired = &Desired{Revision: "r1", Compose: "services: {}\n"}
	step()
	step()
	if applies != 1 || last.AppliedRevision != "r1" {
		t.Fatalf("applied %d times, reported %q", applies, last.AppliedRevision)
	}
	if b, _ := os.ReadFile(filepath.Join(app, "compose.yaml")); string(b) != "services: {}\n" {
		t.Fatalf("compose file: %q", b)
	}

	a = start() // a restart keeps its token and what it applied
	step()
	if registrations != 1 || applies != 1 {
		t.Fatalf("after a restart: registrations %d, applies %d", registrations, applies)
	}

	fail, desired = true, &Desired{Revision: "r2", Compose: "bad"}
	step()
	step() // not tried again straight away; the error is reported
	if applies != 2 || last.ApplyError != "no such image" || last.AppliedRevision != "r1" {
		t.Fatalf("applies %d, report %+v", applies, last)
	}
}

func TestChecksInWhileInstalling(t *testing.T) {
	beats := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/agent/register" {
			json.NewEncoder(w).Encode(map[string]string{"agentToken": "t"})
			return
		}
		beats++
		json.NewEncoder(w).Encode(heartbeatReply{Desired: &Desired{Revision: "r1", Compose: "services: {}"}})
	}))
	defer server.Close()
	a := newAgent(server.URL, "one-time", t.TempDir(), t.TempDir())
	a.stats = func() Stats { return Stats{} }
	slow, installs := make(chan struct{}), 0
	a.compose = func(context.Context, string) error {
		installs++
		<-slow
		return nil
	}
	for range 3 {
		if _, err := a.step(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	close(slow)
	<-a.wake
	a.step(context.Background())
	if beats != 4 || installs != 1 || a.read("applied") != "r1" {
		t.Fatalf("beats %d, installs %d", beats, installs)
	}
}

func TestMemoryIsReadFromMeminfo(t *testing.T) {
	total, available, swap := memory("MemTotal:  984064 kB\nMemAvailable:  583680 kB\nSwapTotal: 1572860 kB\nSwapFree: 1571836 kB\n")
	if total != 961 || available != 570 || swap != 1 {
		t.Fatal(total, available, swap)
	}
}
