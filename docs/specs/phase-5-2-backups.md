# 5.2 Backups

Status: built (2026-12-24), signed off to build. Run on real servers against R2 on 2026-12-26 (see PLAN.md). The tab does not yet say "skipped" for a stopped app (Back up now says why it cannot run). Restore is 5.3 and is not part of this step.

## What the customer gets
- A daily backup of the app's data, kept for a number of days. **At most one backup per day** (see "One backup a day"). On by default once storage is set up.
- **Backups tab** (already drawn on mocks): list of backups (time, size, how long it took, done or failed), **Back up now**, and a schedule box: on or off, hour of the day (in their own time zone), days to keep (1 to 30, default 7).
- States: loading, empty ("No backup yet"), error, a backup running (live steps), failed (with the reason), and **"Backups are not set up yet"** when staff have not configured storage.
- A stopped or paused app is skipped and the tab says so.

## What staff get (Admin > Backups)
- **Storage settings**: type is S3-compatible, so one form covers Cloudflare R2, AWS S3, Backblaze, MinIO and the like: endpoint (empty = AWS), region (R2: `auto`), bucket, access key id, secret key (write-only: shown as "set", never read back), and a **base folder**.
- **Base folder**: default `vps-backups` at the root of the bucket. Under it each instance gets its own folder, named after the instance id (`vps-backups/ins_abc123/`). Staff can change the base folder; existing backups stay where they are, and the page says so.
- **Test connection**: writes, reads and deletes a small object, and reports the plain-language result.
- A list of recent backups across all instances with failures first, and the total stored.
- Settings are saved in the database; the secret is stored sealed with `SECRETS_KEY` like other secrets.

## One backup a day
- A day is the customer's own calendar day (their time zone). Every backup is tagged with its day.
- **Back up now** always takes a fresh backup. When it has finished successfully, any earlier backup of the same day (the scheduled one, or an earlier manual one) is deleted, so the newest is the only one left for that day.
- The old one is deleted only after the new one succeeded. A failed backup removes nothing.
- If a manual backup already exists for today when the scheduled hour comes, the scheduled one is skipped.
- Only one backup runs at a time per instance; Back up now is refused while one is running.
- The list therefore shows one row per day, at most the "days to keep" number of rows. Because restic stores only what changed, replacing a day's backup costs little extra storage.

## How a backup runs (no temporary copy, any size)
1. The worker (once a minute) finds instances whose hour has come and that have no backup today, or takes a "Back up now" request, and records a `backup` job and a `backups` row.
2. The API puts a backup request into what the agent is told (the same desired-state channel as restart). It carries the repository address, the storage credentials, the instance's repository password and what to back up.
3. The agent runs **restic** straight against the bucket: files are read, split, encrypted and uploaded in small pieces. Databases are dumped by piping the dump into restic (`pg_dump | restic backup --stdin`), so no dump file is written. Nothing big touches the server's disk (only a capped cache).
4. It runs at low priority (nice and ionice) with one reader, so the app stays responsive on a 1 GB server.
5. When done, the agent reports snapshot id, size and time. The job closes; the same day's older snapshots are removed, then days beyond "days to keep" (`forget --prune`) as the last step.
- The first backup uploads everything and can take a long time on big data (30 GB is tens of minutes); later ones upload only what changed.
- Files are copied while the app runs (consistent after a crash, not at one instant). Databases are dumped properly, so they are consistent. The template declares what to back up: its data volumes, plus a dump command for databases (the platform-added Postgres is automatic; Uptime Kuma's SQLite gets a dump command).
- restic is installed by first boot on new servers, and by the agent the first time a backup is asked of an older one.
- A backup that does not finish within a day is marked failed; the next day's backup tries again. Storage not set up, unreachable or full gives a failed backup with the storage's own message, shown to staff in full and to the customer in plain words.

## Data
- `settings` row `backup-storage` (sealed secret). Instance columns: `backupEnabled`, `backupHour`, `backupKeep`, sealed `repoPassword` (made at first use; **losing `SECRETS_KEY` loses access to every backup**).
- Table `backups` (id, instanceId, kind manual or scheduled, status running/done/failed, snapshotId, sizeBytes, error, startedAt, finishedAt).
- Agent: new fields in the heartbeat reply (`backup` request) and report (`backupResult`).

## API
- Customer: `GET /instances/:id/backups`, `POST /instances/:id/backups`, `GET` and `PUT /instances/:id/backups/schedule` (team admins change, members look).
- Staff: `GET` and `PUT /admin/backup-storage`, `POST /admin/backup-storage/test`, `GET /admin/backups`.

## Done when
- Unit tests: the schedule picks the right instances (time zones, once a day, skips stopped, skips when a manual one exists today), a new backup replaces the same day's older ones only after it succeeded, the secret is never returned, settings reject a bad endpoint, the backup request reaches the agent and its result closes the job; Go tests for the restic command lines and the dump pipe.
- **Real run** on a 1 GB droplet with about 12 GB of data plus a database: the backup finishes, the app keeps answering during it, memory does not run out, extra disk used stays small, the second backup takes seconds, and old snapshots are removed by the keep rule. Checked against both Cloudflare R2 and a second S3-compatible store (a MinIO container). A manual backup after a scheduled one the same day leaves exactly one backup for that day; a failed one leaves the old one.
- Web: Backups tab and Admin > Backups on real data, screenshots of every state in both themes.

## Decision for you: who can read other customers' backups
Every server needs storage credentials to upload. Cloudflare R2 and AWS can hand out short-lived credentials limited to one folder, but plain S3-compatible stores cannot, so a first version would give every server the **same** keys. Each instance's backup is encrypted with its own password, so a stolen key cannot read another customer's data. It could still delete or overwrite other backups.
- **Version one (proposed):** shared keys, per-instance encryption. Tell staff to use a bucket with versioning or object lock where possible.
- **Hardening later:** limited credentials per instance on R2 and AWS, used automatically when the store supports it.

## Not in this step
Restore (5.3), update with snapshot (5.4), keeping backups 30 days after delete (5.6), charging for extra storage, a size limit per plan (we show usage first), email on failure.
