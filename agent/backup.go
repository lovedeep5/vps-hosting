package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// BackupRequest is what the API asks for in a heartbeat reply while a backup is wanted.
type BackupRequest struct {
	ID        string            `json:"id"`
	Day       string            `json:"day"`
	KeepDays  int               `json:"keepDays"`
	Volumes   []string          `json:"volumes"`
	Databases []string          `json:"databases"`
	Repo      string            `json:"repo"`
	Env       map[string]string `json:"env"`
	Password  string            `json:"password"`
	// Safety: taken before a restore; kept apart from the one-a-day rule
	Safety bool `json:"safety,omitempty"`
	// Protect: a backup whose snapshots must survive this run (the one being restored)
	Protect string `json:"protect,omitempty"`
}

// BackupReport is what we say back, in every heartbeat, until the API stops asking for that backup.
type BackupReport struct {
	ID          string   `json:"id"`
	State       string   `json:"state"` // running, done, failed
	Step        string   `json:"step,omitempty"`
	SnapshotIDs []string `json:"snapshotIds,omitempty"`
	SizeBytes   int64    `json:"sizeBytes,omitempty"`
	Error       string   `json:"error,omitempty"`
}

// Snapshot is one restic snapshot as `restic snapshots --json` lists it.
type Snapshot struct {
	ID   string   `json:"id"`
	Tags []string `json:"tags"`
}

func tagValue(s Snapshot, key string) string {
	for _, t := range s.Tags {
		if strings.HasPrefix(t, key+":") {
			return strings.TrimPrefix(t, key+":")
		}
	}
	return ""
}

// safetyKeep is how long a safety backup (taken before a restore) is kept.
const safetyKeep = 7 * 24 * time.Hour

func isSafety(s Snapshot) bool { return tagValue(s, "kind") == "safety" }

// planForget says which snapshots to remove once backup `current` of `day` succeeded.
// A regular backup removes the day's other regular backups (one backup a day) and every regular backup of days older
// than the newest keepDays. A safety backup removes the previous safety backups instead, except the one being
// restored (`protect`). Safety snapshots older than a week go either way. Snapshots we did not tag are never touched.
func planForget(snaps []Snapshot, current, day string, keepDays int, safety bool, protect string) []string {
	var out []string
	today, _ := time.Parse("2006-01-02", day)
	for _, s := range snaps {
		b, d := tagValue(s, "backup"), tagValue(s, "day")
		if b == "" || d == "" || b == current || b == protect || !isSafety(s) {
			continue
		}
		old := false
		if t, err := time.Parse("2006-01-02", d); err == nil && !today.IsZero() {
			old = today.Sub(t) > safetyKeep
		}
		if safety || old {
			out = append(out, s.ID)
		}
	}
	if safety {
		return out
	}
	days := map[string]bool{day: true}
	for _, s := range snaps {
		if d := tagValue(s, "day"); d != "" && !isSafety(s) {
			days[d] = true
		}
	}
	var list []string
	for d := range days {
		list = append(list, d)
	}
	sort.Sort(sort.Reverse(sort.StringSlice(list)))
	if keepDays < 1 {
		keepDays = 1
	}
	keep := map[string]bool{}
	for i, d := range list {
		if i < keepDays {
			keep[d] = true
		}
	}
	for _, s := range snaps {
		b, d := tagValue(s, "backup"), tagValue(s, "day")
		if b == "" || d == "" || b == current || isSafety(s) {
			continue
		}
		if d == day || !keep[d] {
			out = append(out, s.ID)
		}
	}
	return out
}

// backupRunner does one backup. The commands are fields so tests can swap them.
type backupRunner struct {
	appDir string
	// run returns the output of a command; stdin may be nil
	run func(ctx context.Context, env []string, name string, args ...string) ([]byte, error)
	// dump streams a database dump into restic
	dump     func(ctx context.Context, env []string, repoArgs []string, database, tags string) ([]byte, error)
	progress func(step string)
}

func lowPriority(name string, args []string) (string, []string) {
	var pre []string
	if p, err := exec.LookPath("nice"); err == nil {
		pre = append(pre, p, "-n", "19")
	}
	if p, err := exec.LookPath("ionice"); err == nil {
		pre = append(pre, p, "-c", "3")
	}
	if len(pre) == 0 {
		return name, args
	}
	return pre[0], append(append(pre[1:], name), args...)
}

func defaultRun(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env = append(os.Environ(), env...)
	var out, errb bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errb
	err := cmd.Run()
	if err != nil {
		return out.Bytes(), fmt.Errorf("%s: %v: %s", filepath.Base(name), err, tail(errb.String(), 400))
	}
	return out.Bytes(), nil
}

func tail(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) > n {
		return s[len(s)-n:]
	}
	return s
}

// dockerDump pipes `pg_dump` of the app's Postgres straight into restic: nothing is written to the server's disk.
func (r *backupRunner) dockerDump(ctx context.Context, env []string, repoArgs []string, database, tags string) ([]byte, error) {
	dump := exec.CommandContext(ctx, "docker", "compose", "-f", filepath.Join(r.appDir, "compose.yaml"), "exec", "-T", "vps-postgres", "pg_dump", "-U", "app", "app")
	var dumpErr bytes.Buffer
	dump.Stderr = &dumpErr
	pipe, err := dump.StdoutPipe()
	if err != nil {
		return nil, err
	}
	args := append(append([]string{}, repoArgs...), "backup", "--json", "--stdin", "--stdin-filename", database+".sql", "--tag", tags)
	name, full := lowPriority("restic", args)
	re := exec.CommandContext(ctx, name, full...)
	re.Env = append(os.Environ(), env...)
	re.Stdin = pipe
	var out, errb bytes.Buffer
	re.Stdout = &out
	re.Stderr = &errb
	if err := dump.Start(); err != nil {
		return nil, err
	}
	rerr := re.Run()
	derr := dump.Wait()
	if derr != nil {
		return nil, fmt.Errorf("the %s dump failed: %v: %s", database, derr, tail(dumpErr.String(), 300))
	}
	if rerr != nil {
		return nil, fmt.Errorf("restic: %v: %s", rerr, tail(errb.String(), 400))
	}
	return out.Bytes(), nil
}

// summary reads the last "summary" line of `restic backup --json`.
func summary(out []byte) (id string, bytesDone int64, err error) {
	sc := bufio.NewScanner(bytes.NewReader(out))
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	for sc.Scan() {
		var m struct {
			Type      string `json:"message_type"`
			SnapID    string `json:"snapshot_id"`
			Processed int64  `json:"total_bytes_processed"`
		}
		if json.Unmarshal(sc.Bytes(), &m) == nil && m.Type == "summary" && m.SnapID != "" {
			id, bytesDone = m.SnapID, m.Processed
		}
	}
	if id == "" {
		return "", 0, errors.New("restic did not report a snapshot")
	}
	return id, bytesDone, nil
}

// volumePath is where docker keeps a named volume of the app (compose project "app").
func volumePath(ctx context.Context, run func(context.Context, []string, string, ...string) ([]byte, error), name string) (string, error) {
	out, err := run(ctx, nil, "docker", "volume", "inspect", "--format", "{{.Mountpoint}}", "app_"+name)
	if err != nil {
		return "", fmt.Errorf("the volume %s was not found: %v", name, err)
	}
	return strings.TrimSpace(string(out)), nil
}

func (r *backupRunner) do(ctx context.Context, q BackupRequest) (BackupReport, error) {
	rep := BackupReport{ID: q.ID}
	var env []string
	for k, v := range q.Env {
		env = append(env, k+"="+v)
	}
	env = append(env, "RESTIC_PASSWORD="+q.Password, "RESTIC_REPOSITORY="+q.Repo)
	if r.progress == nil {
		r.progress = func(string) {}
	}
	r.progress("prepare")
	// restic is installed on first use, then kept
	if _, err := r.run(ctx, nil, "restic", "version"); err != nil {
		if _, err := r.run(ctx, nil, "apt-get", "install", "-y", "restic"); err != nil {
			return rep, fmt.Errorf("restic could not be installed: %v", err)
		}
	}
	// locks left by a crashed run would block the tidy step; this removes only stale ones
	_, _ = r.run(ctx, env, "restic", "unlock")
	if _, err := r.run(ctx, env, "restic", "cat", "config"); err != nil {
		if _, err := r.run(ctx, env, "restic", "init"); err != nil {
			return rep, fmt.Errorf("the storage did not accept the backup folder: %v", err)
		}
	}
	r.progress("upload")
	tags := "day:" + q.Day + ",backup:" + q.ID
	if q.Safety {
		tags += ",kind:safety"
	}
	var ids []string
	for _, v := range q.Volumes {
		path, err := volumePath(ctx, r.run, v)
		if err != nil {
			return rep, err
		}
		args := []string{"backup", "--json", "--read-concurrency", "1", "--tag", tags + ",vol:" + v, "--host", "app", path}
		name, full := lowPriority("restic", args)
		out, err := r.run(ctx, env, name, full...)
		if err != nil {
			return rep, err
		}
		id, n, err := summary(out)
		if err != nil {
			return rep, err
		}
		ids = append(ids, id)
		rep.SizeBytes += n
	}
	for _, d := range q.Databases {
		if d != "postgres" {
			return rep, fmt.Errorf("database type %q is not supported", d)
		}
		out, err := r.dump(ctx, env, []string{}, "postgres", tags+",db:postgres")
		if err != nil {
			return rep, err
		}
		id, n, err := summary(out)
		if err != nil {
			return rep, err
		}
		ids = append(ids, id)
		rep.SizeBytes += n
	}
	if len(ids) == 0 {
		return rep, errors.New("this app has nothing to back up")
	}
	rep.SnapshotIDs = ids
	// the new backup is safe: only now are the day's older ones and expired days removed. A failure here is
	// not the backup's failure; what is left is removed by the next run.
	r.progress("tidy")
	if out, err := r.run(ctx, env, "restic", "snapshots", "--json"); err == nil {
		var snaps []Snapshot
		if json.Unmarshal(out, &snaps) == nil {
			if drop := planForget(snaps, q.ID, q.Day, q.KeepDays, q.Safety, q.Protect); len(drop) > 0 {
				if _, err := r.run(ctx, env, "restic", append([]string{"forget", "--prune"}, drop...)...); err != nil {
					fmt.Fprintf(os.Stderr, "backup tidy: %v\n", err)
				}
			}
		}
	}
	return rep, nil
}

// backupState holds what the agent says about its current backup.
type backupState struct {
	mu   sync.Mutex
	cur  *BackupReport
	busy bool
}

func (s *backupState) set(r BackupReport) { s.mu.Lock(); s.cur = &r; s.mu.Unlock() }

// current is the report to send now (nil when none).
func (s *backupState) current() *BackupReport {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cur == nil {
		return nil
	}
	c := *s.cur
	return &c
}

// onReply: called with the request in a heartbeat reply (nil = none). Starts the work, or forgets a report the API has accepted.
func (a *agent) onBackup(ctx context.Context, q *BackupRequest) {
	s := &a.backup
	s.mu.Lock()
	if q == nil || (s.cur != nil && s.cur.ID != q.ID) {
		// the API no longer wants what we reported on
		if !s.busy {
			s.cur = nil
		}
	}
	start := q != nil && s.cur == nil && !s.busy
	if start {
		s.busy = true
		s.cur = &BackupReport{ID: q.ID, State: "running", Step: "prepare"}
	}
	s.mu.Unlock()
	if !start {
		return
	}
	go func(q BackupRequest) {
		defer func() {
			if p := recover(); p != nil {
				s.set(BackupReport{ID: q.ID, State: "failed", Error: fmt.Sprint("the agent stopped: ", p)})
			}
			s.mu.Lock()
			s.busy = false
			s.mu.Unlock()
		}()
		ctx, cancel := context.WithTimeout(ctx, 23*time.Hour)
		defer cancel()
		r := &backupRunner{appDir: a.appDir, run: defaultRun, progress: func(step string) { s.set(BackupReport{ID: q.ID, State: "running", Step: step}) }}
		r.dump = r.dockerDump
		rep, err := r.do(ctx, q)
		if err != nil {
			s.set(BackupReport{ID: q.ID, State: "failed", Error: tail(err.Error(), 500)})
			return
		}
		rep.State = "done"
		s.set(rep)
	}(*q)
}
