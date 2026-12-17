package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Desired is what should be running: a Compose file, and a revision that changes when it does.
type Desired struct {
	Revision string `json:"revision"`
	Compose  string `json:"compose"`
}

type heartbeatReply struct {
	IntervalSeconds int      `json:"intervalSeconds"`
	Desired         *Desired `json:"desired"`
}

type report struct {
	Version         string `json:"version"`
	Stats           Stats  `json:"stats"`
	AppliedRevision string `json:"appliedRevision,omitempty"`
	ApplyError      string `json:"applyError,omitempty"`
}

const (
	defaultWait = 20 * time.Second
	retryWait   = 10 * time.Second
	// a failed revision is tried again, but not on every check-in
	retryApplyAfter = 2 * time.Minute
)

type agent struct {
	api, registration, stateDir, appDir string
	token                               string
	client                              *http.Client
	applyError                          string
	failedRevision                      string
	failedAt                            time.Time
	// swapped out in tests
	compose func(ctx context.Context, dir string) error
	stats   func() Stats
}

func newAgent(api, registration, stateDir, appDir string) *agent {
	return &agent{
		api:          strings.TrimRight(api, "/"),
		registration: registration,
		stateDir:     stateDir,
		appDir:       appDir,
		client:       &http.Client{Timeout: 30 * time.Second},
		compose:      composeUp,
		stats:        readStats,
	}
}

// step does one round: register if needed, check in, apply what changed. It returns how long to wait.
func (a *agent) step(ctx context.Context) (time.Duration, error) {
	if a.token == "" {
		if err := a.register(ctx); err != nil {
			return retryWait, fmt.Errorf("register: %w", err)
		}
	}
	applied := a.read("applied")
	var reply heartbeatReply
	err := a.post(ctx, "/agent/heartbeat", a.token, report{Version: version, Stats: a.stats(), AppliedRevision: applied, ApplyError: a.applyError}, &reply)
	if err != nil {
		return retryWait, fmt.Errorf("heartbeat: %w", err)
	}
	wait := defaultWait
	if reply.IntervalSeconds > 0 {
		wait = time.Duration(reply.IntervalSeconds) * time.Second
	}
	d := reply.Desired
	if d == nil || d.Revision == applied || (d.Revision == a.failedRevision && time.Since(a.failedAt) < retryApplyAfter) {
		return wait, nil
	}
	if err := a.apply(ctx, *d); err != nil {
		a.applyError, a.failedRevision, a.failedAt = err.Error(), d.Revision, time.Now()
		return wait, fmt.Errorf("apply %s: %w", d.Revision, err)
	}
	a.applyError, a.failedRevision = "", ""
	return time.Second, nil // report the good news straight away
}

func (a *agent) register(ctx context.Context) error {
	if saved := a.read("token"); saved != "" {
		a.token = saved
		return nil
	}
	var reply struct {
		AgentToken string `json:"agentToken"`
	}
	if err := a.post(ctx, "/agent/register", "", map[string]string{"token": a.registration}, &reply); err != nil {
		return err
	}
	if reply.AgentToken == "" {
		return fmt.Errorf("no token in the reply")
	}
	if err := a.write("token", reply.AgentToken); err != nil {
		return err
	}
	a.token = reply.AgentToken
	return nil
}

func (a *agent) apply(ctx context.Context, d Desired) error {
	if err := os.MkdirAll(a.appDir, 0o700); err != nil {
		return err
	}
	// holds the app's passwords and keys
	if err := os.WriteFile(filepath.Join(a.appDir, "compose.yaml"), []byte(d.Compose), 0o600); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	if err := a.compose(ctx, a.appDir); err != nil {
		return err
	}
	return a.write("applied", d.Revision)
}

func composeUp(ctx context.Context, dir string) error {
	cmd := exec.CommandContext(ctx, "docker", "compose", "-f", filepath.Join(dir, "compose.yaml"), "up", "-d", "--remove-orphans")
	out, err := cmd.CombinedOutput()
	if err != nil {
		text := strings.TrimSpace(string(out))
		if len(text) > 500 {
			text = text[len(text)-500:]
		}
		return fmt.Errorf("%v: %s", err, text)
	}
	return nil
}

func (a *agent) read(name string) string {
	b, err := os.ReadFile(filepath.Join(a.stateDir, name))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func (a *agent) write(name, value string) error {
	if err := os.MkdirAll(a.stateDir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(a.stateDir, name), []byte(value), 0o600)
}

func (a *agent) post(ctx context.Context, path, token string, body, into any) error {
	b, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.api+path, bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("content-type", "application/json")
	if token != "" {
		req.Header.Set("authorization", "Bearer "+token)
	}
	res, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(into)
}
