package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Desired is what should be running: a Compose file, and a revision that changes when it does.
type Desired struct {
	Revision string `json:"revision"`
	Compose  string `json:"compose"`
	// Stopped: the app is switched off but kept, with its data
	Stopped bool `json:"stopped"`
	// Restart goes up each time the customer restarts the app
	Restart int `json:"restart"`
}

type heartbeatReply struct {
	IntervalSeconds int      `json:"intervalSeconds"`
	Desired         *Desired `json:"desired"`
	// LogsRequest: the customer wants the logs; answered once per id
	LogsRequest string `json:"logsRequest"`
	// AgentSha256: the hash of the agent we should be running; empty = no opinion
	AgentSha256 string `json:"agentSha256"`
	// Backup: a backup the API wants taken
	Backup *BackupRequest `json:"backup"`
	// Restore: a backup the API wants put back
	Restore *RestoreRequest `json:"restore"`
}

// Container is one container on the server.
type Container struct {
	Name     string `json:"name"`
	State    string `json:"state"`
	MemoryMb int    `json:"memoryMb,omitempty"`
}

type report struct {
	Version         string         `json:"version"`
	Stats           Stats          `json:"stats"`
	AppliedRevision string         `json:"appliedRevision,omitempty"`
	ApplyError      string         `json:"applyError,omitempty"`
	Containers      []Container    `json:"containers"`
	Backup          *BackupReport  `json:"backup,omitempty"`
	Restore         *RestoreReport `json:"restore,omitempty"`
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
	// an install can take minutes, so it runs on the side and we keep checking in
	installing chan applyResult
	wake       chan struct{}
	// swapped out in tests
	compose func(ctx context.Context, dir string, args ...string) error
	stats   func() Stats
	// what docker says: containers, and the tail of one container's log
	containers func(ctx context.Context) []Container
	logTail    func(ctx context.Context, name string) string
	logsDone   string
	backup     backupState
	restore    restoreState
	// self-update: the file to replace (empty = this program) and when a failed try happened
	exe            string
	updateFailedAt time.Time
}

func newAgent(api, registration, stateDir, appDir string) *agent {
	return &agent{
		api:          strings.TrimRight(api, "/"),
		registration: registration,
		stateDir:     stateDir,
		appDir:       appDir,
		client:       &http.Client{Timeout: 30 * time.Second},
		wake:         make(chan struct{}, 1),
		compose:      composeRun,
		stats:        readStats,
		containers:   dockerContainers,
		logTail:      dockerLogs,
	}
}

// step does one round: register if needed, check in, apply what changed. It returns how long to wait.
func (a *agent) step(ctx context.Context) (time.Duration, error) {
	if a.token == "" {
		if err := a.register(ctx); err != nil {
			return retryWait, fmt.Errorf("register: %w", err)
		}
	}
	a.collect()
	applied := a.read("applied")
	var reply heartbeatReply
	err := a.post(ctx, "/agent/heartbeat", a.token, report{Version: version, Stats: a.stats(), AppliedRevision: applied, ApplyError: a.applyError, Containers: a.containers(ctx), Backup: a.backup.current(), Restore: a.restore.current()}, &reply)
	if err != nil {
		return retryWait, fmt.Errorf("heartbeat: %w", err)
	}
	if reply.LogsRequest != "" && reply.LogsRequest != a.logsDone {
		a.logsDone = reply.LogsRequest
		go a.sendLogs(ctx, reply.LogsRequest)
	}
	a.onBackup(ctx, reply.Backup)
	a.onRestore(ctx, reply.Restore)
	// a new version waits for any install to finish
	if reply.AgentSha256 != "" && a.installing == nil {
		if err := a.selfUpdate(ctx, reply.AgentSha256); err != nil {
			if errors.Is(err, errUpdated) {
				return 0, err
			}
			log.Print(err)
		}
	}
	wait := defaultWait
	if reply.IntervalSeconds > 0 {
		wait = time.Duration(reply.IntervalSeconds) * time.Second
	}
	d := reply.Desired
	if a.installing != nil || a.restore.isBusy() || d == nil || d.Revision == applied || (d.Revision == a.failedRevision && time.Since(a.failedAt) < retryApplyAfter) {
		return wait, nil
	}
	done := make(chan applyResult, 1)
	a.installing = done
	go func(d Desired) {
		done <- applyResult{d.Revision, a.apply(ctx, d)}
		a.wake <- struct{}{}
	}(*d)
	return wait, nil
}

type applyResult struct {
	revision string
	err      error
}

// collect notes how an install that has finished went.
func (a *agent) collect() {
	select {
	case r := <-a.installing: // a nil channel is never ready
		a.installing = nil
		if r.err != nil {
			a.applyError, a.failedRevision, a.failedAt = r.err.Error(), r.revision, time.Now()
			log.Printf("apply %s: %v", r.revision, r.err)
		} else {
			a.applyError, a.failedRevision = "", ""
		}
	default:
	}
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
	ctx, cancel := context.WithTimeout(ctx, 20*time.Minute)
	defer cancel()
	if d.Stopped {
		// a stack that was never created has nothing to stop
		if err := a.compose(ctx, a.appDir, "stop"); err != nil {
			return err
		}
		return a.write("applied", d.Revision)
	}
	if err := a.compose(ctx, a.appDir, "up", "-d", "--remove-orphans"); err != nil {
		return err
	}
	// a restart asked for since the last one; apps changed by "up" were already recreated
	if strconv.Itoa(d.Restart) != a.restarted() {
		if err := a.compose(ctx, a.appDir, "restart"); err != nil {
			return err
		}
		if err := a.write("restarted", strconv.Itoa(d.Restart)); err != nil {
			return err
		}
	}
	return a.write("applied", d.Revision)
}

// restarted is the restart number already carried out; a server that never restarted has done number 0.
func (a *agent) restarted() string {
	if n := a.read("restarted"); n != "" {
		return n
	}
	return "0"
}

func composeRun(ctx context.Context, dir string, args ...string) error {
	cmd := exec.CommandContext(ctx, "docker", append([]string{"compose", "-f", filepath.Join(dir, "compose.yaml")}, args...)...)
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

// dockerContainers lists every container with its state and memory use.
func dockerContainers(ctx context.Context) []Container {
	out, err := exec.CommandContext(ctx, "docker", "ps", "-a", "--format", "{{.Names}}\t{{.State}}").Output()
	if err != nil {
		return nil
	}
	mem := map[string]int{}
	if st, err := exec.CommandContext(ctx, "docker", "stats", "--no-stream", "--format", "{{.Name}}\t{{.MemUsage}}").Output(); err == nil {
		for _, l := range strings.Split(strings.TrimSpace(string(st)), "\n") {
			if name, use, ok := strings.Cut(l, "\t"); ok {
				mem[name] = megabytes(use)
			}
		}
	}
	var list []Container
	for _, l := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if name, state, ok := strings.Cut(l, "\t"); ok {
			list = append(list, Container{Name: name, State: state, MemoryMb: mem[name]})
		}
	}
	return list
}

// megabytes turns "123.4MiB / 960MiB" into 123.
func megabytes(use string) int {
	first, _, _ := strings.Cut(use, "/")
	first = strings.TrimSpace(first)
	n, unit := first, ""
	for i, r := range first {
		if (r < '0' || r > '9') && r != '.' {
			n, unit = first[:i], first[i:]
			break
		}
	}
	v, _ := strconv.ParseFloat(n, 64)
	switch strings.ToLower(unit) {
	case "gib", "gb":
		v *= 1024
	case "kib", "kb", "b":
		v /= 1024
	}
	return int(v)
}

func dockerLogs(ctx context.Context, name string) string {
	out, _ := exec.CommandContext(ctx, "docker", "logs", "--tail", "300", "--timestamps", name).CombinedOutput()
	if len(out) > 64<<10 {
		out = out[len(out)-64<<10:]
	}
	return string(out)
}

// sendLogs uploads the tail of every container's log in one go.
func (a *agent) sendLogs(ctx context.Context, id string) {
	type one struct {
		Name string `json:"name"`
		Text string `json:"text"`
	}
	var all []one
	for _, c := range a.containers(ctx) {
		all = append(all, one{c.Name, a.logTail(ctx, c.Name)})
	}
	var ignore map[string]any
	if err := a.post(ctx, "/agent/logs", a.token, map[string]any{"requestId": id, "containers": all}, &ignore); err != nil {
		log.Printf("logs: %v", err)
		a.logsDone = "" // asked for again at the next check-in
	}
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
