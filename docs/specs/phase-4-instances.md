# Phase 4: Instances on real data

Status: approved 2026-12-23, built (no activity-feed entry: the feed is not real yet; the overview shows availability per hour instead of requests). Already real: list, detail, stop, start, restart (3.5). Left: the overview, logs and metrics tabs still show mock data, and nobody watches an app after setup.

## Steps
1. **4.1 Health watching.** The agent reports each container's state in every heartbeat. The worker probes the health path over https every minute for running instances. Three failures in a row set `health` to unhealthy and the status to "needs a look"; one success sets it back. Each change is written to the activity feed. Overview shows status, URL, health, last check.
2. **4.2 Metrics.** The agent already sends memory and disk; add CPU load and per-container memory. The API keeps one sample per minute for 24 hours (table `instance_metrics`, older rows deleted by the worker). Metrics tab draws memory, CPU and disk from it.
3. **4.3 Logs.** The agent only calls out, so logs are pulled: the customer opens the Logs tab, the API records a request, the next heartbeat (at most 20 s) tells the agent, which sends back the last 300 lines per container in one upload (max 256 KB, kept 5 minutes, then deleted). The tab shows "fetching" until they arrive. Sealed at rest like other secrets, since logs can contain them.
4. **4.4 Web.** Overview, Metrics and Logs tabs read the real endpoints and drop the "available when real servers are connected" note; the mock panel states (normal, empty, error, slow) all stay supported.

## Done when
- On a real server: stopping a container turns health unhealthy within about 3 minutes and starting it turns it back; the metrics tab shows a real memory line; logs of Uptime Kuma appear within 30 s.
- Tests for the watcher (3 failures, recovery), the metrics trim and the log request round trip; agent Go test for the new fields.

## Not in this phase
Alert emails or webhooks, log search or streaming, metrics older than 24 hours, backups (Phase 5).
