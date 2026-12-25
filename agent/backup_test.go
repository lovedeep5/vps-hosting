package main

import (
	"context"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"testing"
)

func snap(id, backup, day string) Snapshot {
	return Snapshot{ID: id, Tags: []string{"day:" + day, "backup:" + backup}}
}

func TestPlanForget(t *testing.T) {
	snaps := []Snapshot{
		snap("a1", "b1", "2026-12-20"), snap("a2", "b1", "2026-12-20"),
		snap("c1", "b2", "2026-12-22"),
		snap("d1", "b3", "2026-12-23"), snap("d2", "b3", "2026-12-23"), // today's earlier backup (two snapshots)
		snap("e1", "b4", "2026-12-23"), snap("e2", "b4", "2026-12-23"), // the new one
		{ID: "x", Tags: []string{"mine"}}, // not ours
	}
	got := planForget(snaps, "b4", "2026-12-23", 2, false, "")
	sort.Strings(got)
	want := []string{"a1", "a2", "d1", "d2"} // c1 is the second newest day: kept
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v want %v", got, want)
	}
	got = planForget(snaps, "b4", "2026-12-23", 1, false, "")
	sort.Strings(got)
	if want := []string{"a1", "a2", "c1", "d1", "d2"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("keep 1: got %v want %v", got, want)
	}
}

func TestBackupRunner(t *testing.T) {
	var calls []string
	run := func(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
		line := name + " " + strings.Join(args, " ")
		calls = append(calls, line)
		switch {
		case strings.Contains(line, "volume inspect"):
			return []byte("/var/lib/docker/volumes/app_data/_data\n"), nil
		case strings.Contains(line, "cat config"):
			return nil, fmt.Errorf("no repo")
		case strings.Contains(line, "snapshots --json"):
			return []byte(`[{"id":"old","tags":["day:2026-12-23","backup:b0"]},{"id":"new","tags":["day:2026-12-23","backup:b1"]}]`), nil
		case strings.Contains(line, "backup --json"):
			return []byte(`{"message_type":"status"}` + "\n" + `{"message_type":"summary","snapshot_id":"s1","total_bytes_processed":2048}`), nil
		}
		return nil, nil
	}
	var steps []string
	r := &backupRunner{run: run, progress: func(s string) { steps = append(steps, s) }}
	r.dump = func(ctx context.Context, env, repo []string, db, tags string) ([]byte, error) {
		return []byte(`{"message_type":"summary","snapshot_id":"s2","total_bytes_processed":100}`), nil
	}
	rep, err := r.do(context.Background(), BackupRequest{ID: "b1", Day: "2026-12-23", KeepDays: 7, Volumes: []string{"data"}, Databases: []string{"postgres"}, Repo: "s3:x", Password: "p"})
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(rep.SnapshotIDs, []string{"s1", "s2"}) || rep.SizeBytes != 2148 {
		t.Fatalf("%+v", rep)
	}
	if !reflect.DeepEqual(steps, []string{"prepare", "upload", "tidy"}) {
		t.Fatalf("%v", steps)
	}
	joined := strings.Join(calls, "\n")
	if !strings.Contains(joined, "restic init") || !strings.Contains(joined, "forget --prune old") || strings.Contains(joined, "forget --prune old new") {
		t.Fatalf("unexpected calls:\n%s", joined)
	}
}

func TestBackupFailureRemovesNothing(t *testing.T) {
	var calls []string
	run := func(ctx context.Context, env []string, name string, args ...string) ([]byte, error) {
		line := name + " " + strings.Join(args, " ")
		calls = append(calls, line)
		if strings.Contains(line, "volume inspect") {
			return []byte("/x"), nil
		}
		if strings.Contains(line, "backup --json") {
			return nil, fmt.Errorf("disk gone")
		}
		return nil, nil
	}
	r := &backupRunner{run: run, progress: func(string) {}}
	if _, err := r.do(context.Background(), BackupRequest{ID: "b1", Day: "d", KeepDays: 7, Volumes: []string{"data"}}); err == nil {
		t.Fatal("want failure")
	}
	for _, c := range calls {
		if strings.Contains(c, "forget") {
			t.Fatalf("removed something after a failure: %s", c)
		}
	}
}

func safe(id, backup, day string) Snapshot {
	return Snapshot{ID: id, Tags: []string{"day:" + day, "backup:" + backup, "kind:safety"}}
}

func TestPlanForgetSafety(t *testing.T) {
	snaps := []Snapshot{
		snap("r1", "b1", "2026-12-23"),  // today's regular backup (the one being restored)
		safe("s0", "sb0", "2026-12-20"), // an old safety backup
		safe("s1", "sb1", "2026-12-23"), // the new safety backup
		safe("s2", "sb2", "2026-12-10"), // very old safety backup
	}
	// a safety backup replaces older safety backups only, and never the regular one
	got := planForget(snaps, "sb1", "2026-12-23", 7, true, "b1")
	sort.Strings(got)
	if want := []string{"s0", "s2"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v want %v", got, want)
	}
	// a regular backup leaves a recent safety backup alone, and drops one older than a week
	got = planForget(snaps, "b9", "2026-12-23", 7, false, "")
	sort.Strings(got)
	if want := []string{"r1", "s2"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("regular: got %v want %v", got, want)
	}
	// the backup being restored is protected even when it is a safety backup
	got = planForget(snaps, "sb9", "2026-12-23", 7, true, "sb0")
	sort.Strings(got)
	if want := []string{"s1", "s2"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("protect: got %v want %v", got, want)
	}
}
