package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// RestoreRequest is what the API asks for in a heartbeat reply while a restore is wanted.
type RestoreRequest struct {
	ID        string            `json:"id"`
	BackupID  string            `json:"backupId"`
	SafetyID  string            `json:"safetyId"`
	Day       string            `json:"day"`
	KeepDays  int               `json:"keepDays"`
	Volumes   []string          `json:"volumes"`
	Databases []string          `json:"databases"`
	Repo      string            `json:"repo"`
	Env       map[string]string `json:"env"`
	Password  string            `json:"password"`
}

// RestoreReport is what we say back in every heartbeat until the API stops asking for that restore.
type RestoreReport struct {
	ID                string   `json:"id"`
	State             string   `json:"state"` // running, done, failed
	Step              string   `json:"step,omitempty"`
	SafetySnapshotIDs []string `json:"safetySnapshotIds,omitempty"`
	SafetyBytes       int64    `json:"safetyBytes,omitempty"`
	Error             string   `json:"error,omitempty"`
}

// restoreRunner puts a backup back. The commands are fields so tests can swap them.
type restoreRunner struct {
	appDir  string
	run     func(ctx context.Context, env []string, name string, args ...string) ([]byte, error)
	compose func(ctx context.Context, dir string, args ...string) error
	backup  *backupRunner
	// pipe streams `restic dump <snapshot> <file>` into psql of the app's Postgres
	pipe     func(ctx context.Context, env []string, snapshot, file string) error
	emptyDir func(path string) error
	progress func(step string, safetyIDs []string, safetyBytes int64)
	// pause between checks that Postgres is up; tests make it zero
	wait time.Duration
}

func emptyDir(path string) error {
	entries, err := os.ReadDir(path)
	if err != nil {
		return err
	}
	for _, e := range entries {
		if err := os.RemoveAll(filepath.Join(path, e.Name())); err != nil {
			return err
		}
	}
	return nil
}

// snapshotFor finds the snapshot of one source (a volume or a database) in one backup.
func (r *restoreRunner) snapshotFor(ctx context.Context, env []string, backupID, source string) (string, error) {
	out, err := r.run(ctx, env, "restic", "snapshots", "--json", "--tag", "backup:"+backupID+","+source)
	if err != nil {
		return "", err
	}
	var snaps []Snapshot
	if err := json.Unmarshal(out, &snaps); err != nil || len(snaps) == 0 {
		return "", fmt.Errorf("this backup has no copy of %s", source)
	}
	return snaps[len(snaps)-1].ID, nil
}

func (r *restoreRunner) psql(ctx context.Context, args ...string) error {
	full := append([]string{"compose", "-f", filepath.Join(r.appDir, "compose.yaml"), "exec", "-T", "vps-postgres"}, args...)
	_, err := r.run(ctx, nil, "docker", full...)
	return err
}

func (r *restoreRunner) dockerPipe(ctx context.Context, env []string, snapshot, file string) error {
	dump := exec.CommandContext(ctx, "restic", "dump", snapshot, file)
	dump.Env = append(os.Environ(), env...)
	var dumpErr bytes.Buffer
	dump.Stderr = &dumpErr
	pipe, err := dump.StdoutPipe()
	if err != nil {
		return err
	}
	load := exec.CommandContext(ctx, "docker", "compose", "-f", filepath.Join(r.appDir, "compose.yaml"), "exec", "-T", "vps-postgres", "psql", "-U", "app", "-d", "app", "-v", "ON_ERROR_STOP=1", "-q")
	load.Stdin = pipe
	var loadErr bytes.Buffer
	load.Stderr = &loadErr
	if err := dump.Start(); err != nil {
		return err
	}
	lerr := load.Run()
	derr := dump.Wait()
	if derr != nil {
		return fmt.Errorf("reading the database copy failed: %v: %s", derr, tail(dumpErr.String(), 300))
	}
	if lerr != nil {
		return fmt.Errorf("loading the database failed: %v: %s", lerr, tail(loadErr.String(), 300))
	}
	return nil
}

// do carries out the restore. On failure it says which step failed (the names the API knows).
func (r *restoreRunner) do(ctx context.Context, q RestoreRequest) (string, error) {
	var env []string
	for k, v := range q.Env {
		env = append(env, k+"="+v)
	}
	env = append(env, "RESTIC_PASSWORD="+q.Password, "RESTIC_REPOSITORY="+q.Repo)

	// 1. the current state is saved first; if that fails nothing has been touched
	r.progress("safety", nil, 0)
	saved, err := r.backup.do(ctx, BackupRequest{ID: q.SafetyID, Day: q.Day, KeepDays: q.KeepDays, Volumes: q.Volumes, Databases: q.Databases, Repo: q.Repo, Env: q.Env, Password: q.Password, Safety: true, Protect: q.BackupID})
	if err != nil {
		return "safety", fmt.Errorf("the safety backup failed, so nothing was changed: %v", err)
	}
	ids, bytes := saved.SnapshotIDs, saved.SizeBytes

	// find everything we need before stopping the app
	files := map[string]string{}
	for _, v := range q.Volumes {
		id, err := r.snapshotFor(ctx, env, q.BackupID, "vol:"+v)
		if err != nil {
			return "safety", fmt.Errorf("%v, so nothing was changed", err)
		}
		files[v] = id
	}
	dbs := map[string]string{}
	for _, d := range q.Databases {
		id, err := r.snapshotFor(ctx, env, q.BackupID, "db:"+d)
		if err != nil {
			return "safety", fmt.Errorf("%v, so nothing was changed", err)
		}
		dbs[d] = id
	}

	r.progress("stop", ids, bytes)
	if err := r.compose(ctx, r.appDir, "stop"); err != nil {
		return "stop", err
	}

	r.progress("files", ids, bytes)
	for _, v := range q.Volumes {
		path, err := volumePath(ctx, r.run, v)
		if err != nil {
			// a new server has no volume yet
			if _, e := r.run(ctx, nil, "docker", "volume", "create", "app_"+v); e != nil {
				return "files", e
			}
			if path, err = volumePath(ctx, r.run, v); err != nil {
				return "files", err
			}
		}
		if err := r.emptyDir(path); err != nil {
			return "files", fmt.Errorf("could not clear %s: %v", v, err)
		}
		if _, err := r.run(ctx, env, "restic", "restore", files[v], "--target", "/"); err != nil {
			return "files", err
		}
	}

	r.progress("database", ids, bytes)
	if len(q.Databases) > 0 {
		if err := r.compose(ctx, r.appDir, "up", "-d", "vps-postgres"); err != nil {
			return "database", err
		}
		ready := false
		for i := 0; i < 60 && !ready; i++ {
			if r.psql(ctx, "pg_isready", "-U", "app") == nil {
				ready = true
				break
			}
			time.Sleep(r.wait)
		}
		if !ready {
			return "database", errors.New("the database did not start")
		}
	}
	for _, d := range q.Databases {
		if d != "postgres" {
			return "database", fmt.Errorf("database type %q is not supported", d)
		}
		if err := r.psql(ctx, "psql", "-U", "app", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", "DROP DATABASE IF EXISTS app WITH (FORCE)", "-c", "CREATE DATABASE app OWNER app"); err != nil {
			return "database", err
		}
		if err := r.pipe(ctx, env, dbs[d], d+".sql"); err != nil {
			return "database", err
		}
	}

	r.progress("start", ids, bytes)
	if err := r.compose(ctx, r.appDir, "up", "-d", "--remove-orphans"); err != nil {
		return "start", err
	}
	return "", nil
}

// restoreState holds what the agent says about its current restore.
type restoreState struct {
	mu   sync.Mutex
	cur  *RestoreReport
	busy bool
}

func (s *restoreState) set(r RestoreReport) { s.mu.Lock(); s.cur = &r; s.mu.Unlock() }

func (s *restoreState) current() *RestoreReport {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cur == nil {
		return nil
	}
	c := *s.cur
	return &c
}

func (s *restoreState) isBusy() bool { s.mu.Lock(); defer s.mu.Unlock(); return s.busy }

// onRestore: called with the request in a heartbeat reply (nil = none).
func (a *agent) onRestore(ctx context.Context, q *RestoreRequest) {
	s := &a.restore
	s.mu.Lock()
	if q == nil || (s.cur != nil && s.cur.ID != q.ID) {
		if !s.busy {
			s.cur = nil
		}
	}
	start := q != nil && s.cur == nil && !s.busy
	if start {
		s.busy = true
		s.cur = &RestoreReport{ID: q.ID, State: "running", Step: "safety"}
	}
	s.mu.Unlock()
	if !start {
		return
	}
	go func(q RestoreRequest) {
		defer func() {
			if p := recover(); p != nil {
				s.set(RestoreReport{ID: q.ID, State: "failed", Step: "files", Error: fmt.Sprint("the agent stopped: ", p)})
			}
			s.mu.Lock()
			s.busy = false
			s.mu.Unlock()
		}()
		ctx, cancel := context.WithTimeout(ctx, 23*time.Hour)
		defer cancel()
		br := &backupRunner{appDir: a.appDir, run: defaultRun, progress: func(string) {}}
		br.dump = br.dockerDump
		r := &restoreRunner{appDir: a.appDir, run: defaultRun, compose: a.compose, backup: br, emptyDir: emptyDir, wait: time.Second}
		r.pipe = r.dockerPipe
		r.progress = func(step string, ids []string, n int64) {
			s.set(RestoreReport{ID: q.ID, State: "running", Step: step, SafetySnapshotIDs: ids, SafetyBytes: n})
		}
		step, err := r.do(ctx, q)
		cur := s.current()
		rep := RestoreReport{ID: q.ID, State: "done", Step: "start"}
		if cur != nil {
			rep.SafetySnapshotIDs, rep.SafetyBytes = cur.SafetySnapshotIDs, cur.SafetyBytes
		}
		if err != nil {
			rep.State, rep.Step, rep.Error = "failed", step, tail(strings.TrimSpace(err.Error()), 500)
		}
		s.set(rep)
	}(*q)
}
