package main

import (
	"context"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

type rig struct {
	calls []string
	steps []string
	fail  string // a substring of a command that fails
}

func (g *rig) runner() *restoreRunner {
	run := func(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
		line := name + " " + strings.Join(args, " ")
		g.calls = append(g.calls, line)
		if g.fail != "" && strings.Contains(line, g.fail) {
			return nil, fmt.Errorf("boom")
		}
		switch {
		case strings.Contains(line, "volume inspect"):
			return []byte("/var/lib/docker/volumes/app_data/_data\n"), nil
		case strings.Contains(line, "snapshots --json --tag"):
			return []byte(`[{"id":"snap-` + line[strings.LastIndex(line, ",")+1:] + `","tags":[]}]`), nil
		case strings.Contains(line, "snapshots --json"):
			return []byte(`[]`), nil
		case strings.Contains(line, "backup --json"):
			return []byte(`{"message_type":"summary","snapshot_id":"safe1","total_bytes_processed":10}`), nil
		}
		return nil, nil
	}
	compose := func(ctx context.Context, dir string, args ...string) error {
		g.calls = append(g.calls, "compose "+strings.Join(args, " "))
		if g.fail != "" && strings.Contains("compose "+strings.Join(args, " "), g.fail) {
			return fmt.Errorf("boom")
		}
		return nil
	}
	br := &backupRunner{run: run, progress: func(string) {}}
	br.dump = func(ctx context.Context, env, repo []string, db, tags string) ([]byte, error) {
		g.calls = append(g.calls, "dump "+tags)
		return []byte(`{"message_type":"summary","snapshot_id":"safe2","total_bytes_processed":5}`), nil
	}
	return &restoreRunner{
		run: run, compose: compose, backup: br,
		pipe: func(ctx context.Context, env []string, snap, file string) error {
			g.calls = append(g.calls, "pipe "+snap+" "+file)
			return nil
		},
		emptyDir: func(path string) error { g.calls = append(g.calls, "empty "+path); return nil },
		progress: func(step string, ids []string, n int64) { g.steps = append(g.steps, step) },
	}
}

var req = RestoreRequest{ID: "job1", BackupID: "bk1", SafetyID: "sf1", Day: "2026-12-26", KeepDays: 7, Volumes: []string{"data"}, Databases: []string{"postgres"}, Repo: "s3:x", Password: "p"}

func index(calls []string, sub string) int {
	for i, c := range calls {
		if strings.Contains(c, sub) {
			return i
		}
	}
	return -1
}

func TestRestoreOrder(t *testing.T) {
	g := &rig{}
	step, err := g.runner().do(context.Background(), req)
	if err != nil || step != "" {
		t.Fatalf("%s %v", step, err)
	}
	if !reflect.DeepEqual(g.steps, []string{"safety", "stop", "files", "database", "start"}) {
		t.Fatalf("steps %v", g.steps)
	}
	// the safety backup (tagged) is saved before anything is stopped or replaced
	safe, stop, empty, restore, drop, pipe, up := index(g.calls, "kind:safety"), index(g.calls, "compose stop"), index(g.calls, "empty "), index(g.calls, "restic restore"), index(g.calls, "DROP DATABASE"), index(g.calls, "pipe "), index(g.calls, "compose up -d --remove-orphans")
	if !(safe >= 0 && safe < stop && stop < empty && empty < restore && restore < drop && drop < pipe && pipe < up) {
		t.Fatalf("order wrong: %v", g.calls)
	}
	if !strings.Contains(strings.Join(g.calls, "\n"), "restic restore snap-vol:data --target /") || !strings.Contains(strings.Join(g.calls, "\n"), "pipe snap-db:postgres postgres.sql") {
		t.Fatalf("wrong snapshots chosen: %v", g.calls)
	}
}

func TestRestoreSafetyFailureChangesNothing(t *testing.T) {
	g := &rig{fail: "backup --json"}
	step, err := g.runner().do(context.Background(), req)
	if err == nil || step != "safety" {
		t.Fatalf("want a safety failure, got %q %v", step, err)
	}
	for _, c := range g.calls {
		if strings.Contains(c, "compose stop") || strings.HasPrefix(c, "empty ") || strings.Contains(c, "restic restore") {
			t.Fatalf("touched the app after a failed safety backup: %s", c)
		}
	}
}

func TestRestoreFailureLeavesAppStopped(t *testing.T) {
	g := &rig{fail: "restic restore"}
	step, err := g.runner().do(context.Background(), req)
	if err == nil || step != "files" {
		t.Fatalf("want a files failure, got %q %v", step, err)
	}
	for _, c := range g.calls {
		if strings.Contains(c, "compose up -d --remove-orphans") {
			t.Fatalf("started the app after a failed restore")
		}
	}
}

func TestRestoreMissingCopyRefusedBeforeStopping(t *testing.T) {
	g := &rig{}
	r := g.runner()
	base := r.run
	r.run = func(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
		if strings.Contains(strings.Join(args, " "), "snapshots --json --tag") {
			return []byte(`[]`), nil
		}
		return base(ctx, env, name, args...)
	}
	step, err := r.do(context.Background(), req)
	if err == nil || step != "safety" || !strings.Contains(err.Error(), "no copy") {
		t.Fatalf("%q %v", step, err)
	}
}
