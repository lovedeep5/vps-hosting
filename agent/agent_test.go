package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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
		a.compose = func(_ context.Context, _ string, _ ...string) error {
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
	a.compose = func(_ context.Context, _ string, _ ...string) error {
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

func TestStopStartAndRestartFollowTheRevision(t *testing.T) {
	var desired Desired
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/agent/register" {
			json.NewEncoder(w).Encode(map[string]string{"agentToken": "t"})
			return
		}
		json.NewEncoder(w).Encode(heartbeatReply{Desired: &desired})
	}))
	defer server.Close()
	state := t.TempDir()
	var ran []string
	start := func() *agent {
		a := newAgent(server.URL, "one-time", state, t.TempDir())
		a.stats = func() Stats { return Stats{} }
		a.compose = func(_ context.Context, _ string, args ...string) error {
			ran = append(ran, strings.Join(args, " "))
			return nil
		}
		return a
	}
	a := start()
	round := func(d Desired) string {
		t.Helper()
		desired, ran = d, nil
		a.step(context.Background())
		if a.installing != nil {
			<-a.wake
		}
		return strings.Join(ran, "; ")
	}
	if got := round(Desired{Revision: "r1", Compose: "x"}); got != "up -d --remove-orphans" {
		t.Fatal("first run:", got)
	}
	if got := round(Desired{Revision: "r2", Compose: "x", Stopped: true}); got != "stop" {
		t.Fatal("stop:", got)
	}
	if got := round(Desired{Revision: "r3", Compose: "x"}); got != "up -d --remove-orphans" {
		t.Fatal("start, no restart asked for:", got)
	}
	if got := round(Desired{Revision: "r4", Compose: "x", Restart: 1}); got != "up -d --remove-orphans; restart" {
		t.Fatal("restart:", got)
	}
	// the restart is not repeated by a later change, even after the agent itself restarts
	a = start()
	if got := round(Desired{Revision: "r5", Compose: "y", Restart: 1}); got != "up -d --remove-orphans" {
		t.Fatal("after restart number 1:", got)
	}
}

func TestMemoryIsReadFromMeminfo(t *testing.T) {
	total, available, swap := memory("MemTotal:  984064 kB\nMemAvailable:  583680 kB\nSwapTotal: 1572860 kB\nSwapFree: 1571836 kB\n")
	if total != 961 || available != 570 || swap != 1 {
		t.Fatal(total, available, swap)
	}
}

func TestCPUAndDockerUnits(t *testing.T) {
	busy, total := cpuTimes("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3")
	if busy != 150 || total != 1000 {
		t.Fatal(busy, total)
	}
	for in, want := range map[string]int{"123.4MiB / 960MiB": 123, "1.5GiB / 2GiB": 1536, "2048KiB / 1GiB": 2} {
		if got := megabytes(in); got != want {
			t.Fatal(in, got, want)
		}
	}
}

func TestSendsContainersAndAnswersALogRequestOnce(t *testing.T) {
	var last report
	var uploads []map[string]any
	request := "ask1"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/agent/heartbeat":
			json.NewDecoder(r.Body).Decode(&last)
			json.NewEncoder(w).Encode(heartbeatReply{IntervalSeconds: 5, LogsRequest: request})
		case "/agent/logs":
			var b map[string]any
			json.NewDecoder(r.Body).Decode(&b)
			uploads = append(uploads, b)
			json.NewEncoder(w).Encode(map[string]bool{"ok": true})
		}
	}))
	defer server.Close()
	a := newAgent(server.URL, "", t.TempDir(), t.TempDir())
	a.token = "t"
	a.stats = func() Stats { return Stats{} }
	a.containers = func(context.Context) []Container {
		return []Container{{Name: "app-app-1", State: "running", MemoryMb: 80}}
	}
	a.logTail = func(_ context.Context, name string) string { return "2026-12-23T10:00:00Z hello from " + name }
	for i := 0; i < 2; i++ {
		if _, err := a.step(context.Background()); err != nil {
			t.Fatal(err)
		}
		time.Sleep(100 * time.Millisecond)
	}
	if len(last.Containers) != 1 || last.Containers[0].MemoryMb != 80 {
		t.Fatal("containers not reported:", last.Containers)
	}
	if len(uploads) != 1 || uploads[0]["requestId"] != "ask1" {
		t.Fatal("expected one upload for ask1, got", uploads)
	}
}

func TestUpdatesItselfOnlyToTheFileItWasTold(t *testing.T) {
	script := "#!/bin/sh\necho 9.9.9\n"
	sum := sha256.Sum256([]byte(script))
	want := hex.EncodeToString(sum[:])
	served := script
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/agent/binary" {
			w.Write([]byte(served))
		}
	}))
	defer server.Close()
	exe := filepath.Join(t.TempDir(), "vps-agent")
	os.WriteFile(exe, []byte("#!/bin/sh\necho old\n"), 0o755)
	a := newAgent(server.URL, "", t.TempDir(), t.TempDir())
	a.exe = exe

	served = "#!/bin/sh\nexit 1\n" // not what we were told: nothing changes
	if err := a.selfUpdate(context.Background(), want); err == nil || errors.Is(err, errUpdated) {
		t.Fatal("a wrong download must be refused, got", err)
	}
	if b, _ := os.ReadFile(exe); !strings.Contains(string(b), "old") {
		t.Fatal("the running file was replaced by a wrong download")
	}
	a.updateFailedAt = time.Time{}
	served = script
	if err := a.selfUpdate(context.Background(), want); !errors.Is(err, errUpdated) {
		t.Fatal("expected the update to happen, got", err)
	}
	if h, _ := fileHash(exe); h != want {
		t.Fatal("the file is not the new one")
	}
	if err := a.selfUpdate(context.Background(), want); err != nil {
		t.Fatal("already current must do nothing:", err)
	}
}
