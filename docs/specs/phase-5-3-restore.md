# 5.3 Restore

Status: draft, waiting for sign-off. Builds on 5.2 (backups in S3-compatible storage, restic, one repo per instance).

## What the customer gets
- **Restore** on a backup row (already drawn on mocks). The dialog says what is replaced (files and database), how much recent work is lost, what is kept (env vars, domains, size, other backups), and that the app is offline for a few minutes.
- A live job with steps: Safety backup, Stopping the app, Restoring files, Restoring the database, Starting the app, Health check.
- Only team admins. Only on a finished backup, with the app running and no other job.
- States: loading, running, done, failed (with a plain reason and what state the app is in).

## Decisions to confirm
1. **Safety backup vs "one backup a day".** Restoring today's backup first takes a safety backup of the current state, and the one-a-day rule would delete today's backup, the one being restored. So: the safety backup (`before-restore`) is outside the one-a-day rule. Only one safety backup is kept per instance (a new one replaces the old one) and it is removed after 7 days. It is listed in the Backups tab as "Before restore".
2. **App version.** There is no real Update yet (5.4), so every backup matches the running version. In 5.3 a restore is refused if the backup's app version differs from the current one ("restoring across versions arrives with Update"). The "goes back to version X" line in the mock dialog is hidden until 5.4.
3. **Same server only.** Restore runs on the instance's own server. A lost server is replaced through support for now (the data is safe in storage); self-serve rebuild comes later.
4. **If a restore fails midway**, the app stays stopped, the job says so, and the safety backup is one click away to put things back. No silent automatic rollback in v1.

## How it works
- `POST /instances/:id/backups/:backupId/restore` (team admin). Checks as above, takes the safety backup through the existing 5.2 path, then sets `servers.restoreRequest` (backup id, snapshot ids, volumes, databases). The heartbeat reply carries it with the bucket keys, like a backup request.
- Agent (`agent/restore.go`): stop the app; for each volume empty the mount directory and `restic restore <snapshot> --target /`; start only `vps-postgres`, drop and recreate the database, then `restic dump <snapshot> postgres.sql | psql`; start the whole app. Reports steps like a backup; the worker closes the job when the health path answers (same as Restart).
- The backup row stores which snapshot holds which volume or database, so a restore picks exactly the right ones.

## Is the data protected inside the backup? (tested, not assumed)
Restic encrypts everything on the server before upload (AES-256), with a different password per instance. Tests:
- Raw objects read straight from the bucket contain none of a known marker text from the app's files or database.
- The wrong password, and another instance's password, cannot open the repo.
- Passwords and bucket keys are never returned to the browser or written to logs, and only that instance's own agent receives its repo password.
- The agent runs restic with the secrets in its environment, not on the command line, so they do not show in the process list.
- Honest limit: the bucket keys are shared by all servers (planned hardening), so a hacked server could delete other customers' backups but not read them.

## Tests
- Unit: planning which snapshots to restore, refusal rules (version mismatch, busy, stopped, wrong team, member role), safety backup replacement and 7 day expiry, job steps.
- Go: restore runner with swapped commands (order of steps, a failure leaves the app stopped and reports it).
- **Real servers** (two 1 GB droplets against R2, deleted afterwards):
  1. Uptime Kuma with 6 GB of random data and a known marker file: back up, then damage the data (delete files, overwrite the blob), restore, and compare checksums of every file.
  2. n8n with a database: back up, change and delete rows, restore, and check the original rows are back and n8n works.
  3. A brand new, empty server restores the same repo with the saved password, to prove a backup does not depend on the server it came from.
  4. The encryption checks above, run against the real bucket.

## Done when
A customer can restore any finished backup from the Backups tab, a restore of 6 GB and of a database each brings back identical data on real servers, a failed restore is reported plainly with the app left safe, and the encryption checks pass.
