# clicks-tech-api: going from 1 replica to 2+

This runbook covers how the technician/customer socket API (`clicks-customer-tech-api`, Railway service `clicks-tech-api`) moves from one replica to several without losing a technician, an SOS or a job event.

**Today (updated 2026-12-06): production runs 1 replica.**
- `numReplicas = 1` and `overlapSeconds = 0` (in `railway.tech.toml`).
- `REDIS_URL` set, **no `SINGLE_INSTANCE` variable** on `clicks-tech-api` (checked 19 and 25 Nov), `TECH_PRESENCE_MODE` unset (= `legacy`).
- The code for every stage is on branch `scale/port-2026-12-06` (cut from `main` on 6 Dec). With no env change it behaves exactly like `main`.
- **Nothing in this document has been applied to production.** Every step below is an env or config change that the owner approves one at a time.

The boot guard (production, tech API) and `SINGLE_INSTANCE`:
- `TECH_PRESENCE_MODE=shared` without `REDIS_URL`: refuses to start.
- `SINGLE_INSTANCE=false` (the explicit "several replicas" statement) without `TECH_PRESENCE_MODE=shared`: refuses to start.
- `REDIS_URL` with `SINGLE_INSTANCE` unset (today's shape): starts, and logs a `config_warning` that several replicas need `shared`. Setting `SINGLE_INSTANCE=true` silences it.

There are three stages, and each one is a stopping point. Staying on any stage forever is safe.

| Stage | Replicas | `TECH_PRESENCE_MODE` | `SINGLE_INSTANCE` | What it buys |
|---|---|---|---|---|
| 0 (today) | 1 | `legacy` (unset) | unset (or `true`) | – |
| 1 | 1 | `single` | unset or `true` | A Redis blip no longer forces connected technicians Offline or skips their job alerts. Hours are counted once. |
| 2 | 1 | `shared` | unset or `true` | Exercises the shared-presence code on one replica, with production traffic and no multi-replica risk. |
| 3 | 2+ | `shared` | `false` | More socket capacity, and a replica can die without an outage. |

---

## 1. How presence works (read this first)

"Presence" answers one question: **does this technician still have a live socket?** The answer decides whether they get auto-Offlined. It is the one piece of state the Redis adapter does *not* share between replicas: the adapter shares emits, not knowledge of who is connected.

| | `legacy` | `single` | `shared` |
|---|---|---|---|
| Who answers | Socket adapter `fetchSockets()` (goes through Redis when it is attached) | This process's own rooms | Own rooms first, then the whole cluster through the adapter (2.5 s limit) |
| On an error or timeout | **Treated as "gone"**: Offline, and the job alert socket emit is skipped | "unknown": nobody is Offlined | "unknown": nobody is Offlined |
| Disconnect grace (30 s, then 60 s follow-up) | Local timer | Local timer | Local timer, plus a Redis grace marker `clicks:tech:grace:<id>` (TTL 105 s) that keeps other replicas' sweeps away |
| Reconnect on another replica | – | – | Broadcasts `presence:cancelGrace`, stamps the heartbeat, deletes the marker |
| Ghost / On Job sweeps | Every replica, no lease | Mongo lease, no overlap | Mongo lease; skip a technician whose grace marker is set **or unreadable** |
| Connected-technician refresh pass (`TECH_PRESENCE_REFRESH_SWEEP_MS`, 20 s; refresh only, never Offlines) | Every replica, `fetchSockets()` | Mongo lease, own rooms | Mongo lease, cluster probe; refreshes on a definite "present" only |
| Offline write | Read, then save (can double-count hours, can overwrite On Job) | One atomic write: Online + stale heartbeat → Offline | Same as `single` |
| Admin map Offline/Online | Local | Local | Broadcast `presence:mapState` so every replica agrees |
| Safe on 2+ replicas? | **No** | **No** (logs to Sentry and stops Offlining if it ever sees a second server) | Yes |

The rule in every non-legacy mode: **only a definite "absent" can make anyone Offline.** A doubt keeps the technician Online and retries. That means a technician who really left can stay Online longer while Redis is down, which is the safe direction: dispatch will see them as stale on the map, not missing.

What is *not* affected by any mode:
- job status transitions;
- multi-job occupancy;
- the SOS claim (a Mongo compare-and-set);
- SkipCash and cash/card confirmation;
- payment status.

The REST resyncs stay as the safety net: `session_sync`, the 15 s finding-technician poll and the tracking resync.

Code: `src/services/techPresence.js`, `src/services/sharedPresence.js`, `src/services/sosSocketService.js` (search `PRESENCE_`).

---

## 2. What to watch

### `/api/health/sockets`

Internal only. Send the `x-internal-secret: $INTERNAL_API_SECRET` header. It never waits on Redis, and every count is for **this replica**.

```bash
curl -s -H "x-internal-secret: $INTERNAL_API_SECRET" https://<tech-api-host>/api/health/sockets | jq
```

| Field | Meaning | Healthy | Act when |
|---|---|---|---|
| `namespaces.technician.registeredUsers` | Technicians with a live socket on this replica | ≈ technicians in the app | It drops sharply while the app fleet is unchanged |
| `presence.mode` | Mode this replica booted with | As configured | It differs between replicas |
| `presence.unknown` | Probes that could not answer since boot | 0 in `single`. Near 0 in `shared`, rising only during Redis trouble | Rising steadily with Redis healthy |
| `presence.unknownSince` | Start of the current run of unknown answers (`shared`) | `null` | Not null for > 15 min: page ops (technicians who left are not being Offlined) |
| `presence.otherServersSeen` | `single` saw another server | `false` | `true`: a second replica exists while in `single`. Go back to 1 replica |
| `presence.serverCount` | Servers the adapter sees | Replica count (`shared`) | Lower than the replica count for > 1 min |
| `presence.autoOffline` / `restoredAfterAutoOffline` | Inferred Offlines and the ones later undone by a reconnect | Restores are a small fraction of Offlines | Restores > 30% of Offlines over a day (technicians bouncing) |
| `presence.grace` | Marker writes, clears and failures (`shared`) | `writeFailed`, `readFailed` ≈ 0 | Climbing (Redis trouble) |
| `runtime.eventLoopDelayMs.p99` | Event-loop delay | < 50 ms | > 200 ms sustained (the replica is saturated) |
| `maps.*` | In-process map sizes | Bounded by fleet size | Growing without bound |
| `guards.events` | Per-socket event bursts (log-only) | Few | A client flooding |

The same snapshot can be logged as a `socket_stats` JSON line: set `SOCKET_STATS_LOG_MS=60000` (off by default). Turn it on before taking the baseline below.

### Business signals

These matter more than the socket numbers. Run them in the Atlas shell or Compass.

```js
// SOS that had to escalate (nobody claimed in time): per day, last 7 days
db.sosrequests.aggregate([
  { $match: { createdAt: { $gte: new Date(Date.now() - 7*864e5) }, escalation_level: { $gte: 1 } } },
  { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, n: { $sum: 1 } } },
  { $sort: { _id: 1 } }
])

// Jobs still waiting for a technician, oldest first
db.jobs.find({ job_status: "pending" }, { createdAt: 1 }).sort({ createdAt: 1 }).limit(10)

// Technicians auto-Offlined in the last hour (inferred, not chosen)
db.technicians.countDocuments({ autoOfflineAt: { $gte: new Date(Date.now() - 36e5) } })

// Socket transport technicians actually use (see section 4)
db.technicianactivitylogs.aggregate([
  { $match: { event: "session.app_opened", at: { $gte: new Date(Date.now() - 7*864e5) } } },
  { $group: { _id: "$metadata.transport", n: { $sum: 1 } } }
])
```

Take a baseline for each signal before every stage, and compare against it for a week after.

---

## 3. Stage 1: `legacy` → `single` (1 replica)

**Prerequisite:** branch `scale/port-2026-12-06` is merged and deployed with no env change.

0. **Observability first (no behaviour change):** set `SOCKET_STATS_LOG_MS=60000` and take the section 2 baseline. Optionally set `TECH_REGISTER_DEDUPE_MS=5000` (skips the second `register` older app builds send on every reconnect: one activity row and one restore check instead of two) and `SINGLE_INSTANCE=true` (silences the boot warning).
1. **Staging first.** Set `TECH_PRESENCE_MODE=single` on staging tech-api and redeploy. Soak for several days with the technician app in real use.
2. **Staging checks:**
   - `presence.mode = single`;
   - `otherServersSeen = false`;
   - `unknown = 0`;
   - technicians who force-quit go Offline about 30–90 s later, exactly once;
   - online hours in the finance portal match the shifts worked.
3. **Production:** set `TECH_PRESENCE_MODE=single` on `clicks-tech-api` and redeploy. Change nothing else.
4. **Watch for a week:** the auto-Offline count should stay flat or fall (fewer false Offlines), with no restores spike and no rise in SOS escalations.

**Rollback:** unset `TECH_PRESENCE_MODE` (back to `legacy`) and redeploy. No data migration either way.

---

## 4. The blocker for 2 replicas: Railway has no sticky sessions

Railway spreads public traffic randomly across a service's replicas and **does not support sticky sessions**.
- Railway docs: https://docs.railway.com/deployments/optimize-performance
- Confirmed on Railway Help Station: https://station.railway.com/feedback/sticky-sessions-fa65efc4

Re-check both before cutover, because this may change.

**Websocket connections are fine.** A websocket is one TCP connection, so it stays on the replica it opened on.

**HTTP long-polling breaks.** Every Socket.IO polling request carries a session id that only the replica which created it knows. The next request lands on the other replica about half the time, gets `400 Session ID unknown`, and the client reconnects, over and over.

All three clients ask for `['websocket', 'polling']`, websocket first (lines as of 6 Dec):
- `clicks-user/lib/core/sos_services/customer_socket_service.dart:97` (branch `feat/customer-markets`)
- `clicks-technician/lib/core/sos_services/technician_socket_service.dart:80` (branch `feat/technician-arrive-500m-app`)
- `clicks-interface/src/components/AdminLayout.jsx:342` (`main`)

Most devices therefore never poll. A device behind a network that blocks websockets (some corporate or hotel Wi-Fi) falls back to polling.

**Before cutover:**

1. **Measure.** Run the "socket transport" query in section 2 over the last week of technician registers. Anything other than `websocket` is a device that would churn on 2 replicas.
2. **Decide one of the following** and record the decision here:
   - **(a) Websocket-only on the server.** This needs a small code change that has **not been built yet**: an env such as `SOCKET_TRANSPORTS=websocket`, read in `src/utils/socketServerOptions.js`, with the current `websocket,polling` as the default. Devices that cannot open a websocket then fail to connect at all, and fall back to the REST polls and resyncs that already exist. Acceptable only if the measured polling share is tiny.
   - **(b) Put a sticky load balancer in front** (for example Nginx or Caddy with `ip_hash`, or cookie affinity, on its own Railway service) and route the tech-api domain through it. This adds one more hop and one more thing to run.
3. **Prove it on staging:** 2 replicas, then force a client onto polling (block websocket in a proxy) and confirm it behaves as decided: it either stays connected (b) or fails over to REST cleanly (a).

This item stays **red** until one of the options is built and proven on staging.

---

## 5. Stage 2: `single` → `shared` (still 1 replica)

**Prerequisites:**
- Stage 1 has run in production for 2+ weeks with zero Offlines caused by an unknown presence.
- The Phase 2 commits (on `scale/port-2026-12-06`) are merged, and CI is green, including `presence-multi-instance.redis.integration.test.js` (it runs against the CI Redis service).

Steps:

1. **Staging:** `TECH_PRESENCE_MODE=shared`, keeping `REDIS_URL` (and `SINGLE_INSTANCE` unset or `true`). Soak.
2. **Staging checks:**
   - `presence.mode = shared`;
   - `serverCount = 1`;
   - `unknownSince = null`;
   - `grace.armed` rises with disconnects and `grace.cleared` follows them;
   - no growth in auto-Offlines compared with `single`.
3. **Redis-down drill on staging** (section 8). It must behave as described before production sees `shared`.
4. **Production:** set `TECH_PRESENCE_MODE=shared` and redeploy. Change nothing else.
5. **Watch for 1+ week:** the same signals as stage 1, and `presence.unknown` stays about 0 while Redis is healthy.

**Rollback:** `TECH_PRESENCE_MODE=single` and redeploy. Leftover grace markers expire on their own within 105 s and nothing reads them in `single`.

---

## 6. Go-live checklist for 2 replicas

Every line must be green, with evidence linked, before anyone changes `numReplicas`.

| # | Item | Evidence |
|---|---|---|
| 1 | `TECH_PRESENCE_MODE=single` in production for 2+ weeks, with zero force-Offlines caused by an unknown presence | `socket_stats` logs; `autoOfflineAt` counts compared with baseline |
| 2 | Phase 2 merged; `shared` in production on the **single** replica for 1+ week; auto-Offlines not up; no technician bouncing; `unknownSince` always null with Redis healthy | `socket_stats` logs, section 2 queries |
| 3 | The two-instance suites are green in CI, including the real-Redis variant (not skipped) | CI run link showing `presence-multi-instance.redis…` passed |
| 4 | Phase 4 socket load test on staging is green at 1 and at 2 replicas for the target load (about 200 concurrent SOS, about 100 technicians): SOS → admin p95 < 1.5 s, fix → customer p95 < 2 s, event-loop p99 < 200 ms | `loadtest/results/` report |
| 5 | Transport decision from section 4 is built and proven on staging | Staging test notes |
| 6 | Redis-down drill (section 8) passed on staging in `shared` with **2** replicas | Drill notes |
| 7 | Cutover and rollback (sections 7 and 9) rehearsed end to end on staging | Rehearsal notes |
| 8 | Owner says "cut over" | Written approval |

---

## 7. Cutover (stage 3)

Pick a low-traffic hour. Dispatch is told in advance, and someone is watching section 2's signals for the first hour.

1. Confirm: production is on `TECH_PRESENCE_MODE=shared`, `REDIS_URL` is set, and every checklist item is green.
2. On `clicks-tech-api`, **set `SINGLE_INSTANCE=false`**. Keep `TECH_PRESENCE_MODE=shared`; the boot guard refuses to start without it:
   > `SINGLE_INSTANCE=false (several replicas) requires TECH_PRESENCE_MODE=shared (shared technician presence)`.
3. In `railway.tech.toml`:
   - set `numReplicas = 2`;
   - **leave `overlapSeconds = 0`** for the first cutover;
   - update the comment above those lines.

   This is a reviewed PR, not a dashboard edit, so the config stays in git.
4. Deploy. Then check **both** replicas:
   - each replica's boot logs `socket_adapter` `adapter: "redis"` and `launch_flags` with `TECH_PRESENCE_MODE: "shared"`;
   - after 1–2 min, `presence.serverCount = 2`.

   `/api/health/sockets` does not say which replica answered, so call it several times: random routing reaches both. Adding the replica's id to that response is a small open item for the Phase 4 PR.
5. **Smoke test** with real apps:
   - a technician goes Online and appears on the admin Live Map;
   - a customer SOS reaches a dispatcher, the claim reaches the customer, then assign → track → arrive → start → pay → complete;
   - a technician force-quits and goes Offline once, 30–90 s later;
   - a technician toggles airplane mode for 20 s and stays Online.
6. Watch for the first hour, then daily for a week:
   - SOS escalations;
   - pending-job age;
   - auto-Offline and restore counts;
   - `unknownSince`;
   - event-loop delay;
   - Redis latency.

After a clean week, decide separately whether to allow `overlapSeconds > 0` (zero-downtime deploys). Rehearse it on staging first: during an overlap, old and new replicas run together, which `shared` handles, but it has not been tested under real deploys.

---

## 8. Redis-down drill (staging)

With `shared` on 2 replicas, make Redis unreachable for 5 minutes: stop the staging Redis, or point one replica at a dead `REDIS_URL` and redeploy it.

Expected:
- `/api/health` returns 503 (`redis: "down"`). Railway calls the healthcheck only while a deploy starts, so it does **not** take a running replica out of rotation. The alert has to come from your own uptime probe (INFRASTRUCTURE.md → Health / uptime). A deploy started during the outage fails its healthcheck, and the previous deployment keeps serving.
- `presence.unknown` rises and `unknownSince` is set. A `presence_unknown` Sentry event arrives, at most once per 5 min per replica.
- **No technician is auto-Offlined** during the outage, including ones who really left.
- Cross-replica emits stop: an SOS created on one replica may not reach dispatchers connected to the other. The REST polls and resyncs keep apps converging, and the SOS escalation sweeper still escalates unclaimed SOS.
- After Redis returns: `unknownSince` goes back to null within one probe, and the next leased sweep Offlines technicians who left during the outage, once each, with hours counted once.

If any technician is Offlined during the outage, or counted twice after it, the drill fails. Stay on 1 replica.

---

## 9. Rollback from 2 replicas

Rollback is always safe, and is the first thing to do if section 2's business signals move the wrong way.

1. In `railway.tech.toml`, set `numReplicas = 1`. On the service, set `SINGLE_INSTANCE=true` (or remove it).
2. Keep `TECH_PRESENCE_MODE=shared` (fine on 1 replica), or go back to `single`.
3. Deploy. If Redis is down at that moment, the new deployment fails its healthcheck and the old one keeps serving; restore Redis, or remove `REDIS_URL` together with going back to `single`. On shutdown, each old replica stops its presence sweeps and releases their leases **before** it disconnects sockets. The disconnects write grace markers, which protect technicians while they reconnect to the remaining replica.
4. Check: `presence.serverCount = 1`, and a smoke test as in section 7, step 5.

No data migration in either direction. Grace markers expire on their own within 105 s.

---

## 10. Env reference (tech-api)

| Variable | Default | Notes |
|---|---|---|
| `TECH_PRESENCE_MODE` | `legacy` | `legacy` \| `single` \| `shared`. Boot guard: `shared` needs `REDIS_URL`; `SINGLE_INSTANCE=false` needs `shared`; `REDIS_URL` with `SINGLE_INSTANCE` unset and not `shared` only warns. |
| `SINGLE_INSTANCE` | – | Unset or `true` while on 1 replica. `false` only at cutover (declares several replicas). |
| `REDIS_URL` | – | Socket adapter, grace markers, shared rate limits and caches. |
| `TECH_DISCONNECT_OFFLINE_MS` | 30000 | Disconnect grace. |
| `TECH_LOCATION_STALE_MS` | 60000 | Heartbeat age that counts as gone (follow-up window). |
| `TECH_OFFLINE_SWEEP_MS` | 60000 | Ghost-Online sweep interval. |
| `TECH_PRESENCE_REFRESH_SWEEP_MS` | 20000 | Connected-technician heartbeat refresh pass (from `main`). Leased in `single`/`shared`. |
| `TECH_AUTO_OFFLINE_RESTORE_MS` | 3600000 | A reconnect undoes an auto-Offline only this soon after it (from `main`; every mode). |
| `TECH_PRESENCE_UNKNOWN_RETRY_MS` | 10000 | Re-check delay after an unknown answer. |
| `TECH_PRESENCE_PROBE_TIMEOUT_MS` | 2500 | `shared`: budget for the cluster probe. |
| `TECH_PRESENCE_UNKNOWN_ALERT_MS` | 300000 | `shared`: minimum gap between `presence_unknown` Sentry reports. |
| `TECH_GRACE_MARKER_TTL_MS` | grace + stale + 15000 (105000) | `shared`: grace marker lifetime. |
| `SOCKET_ADAPTER_REQUESTS_TIMEOUT_MS` | 3000 in `shared` (library default 5000 otherwise) | Redis adapter request timeout. |
| `TECH_REGISTER_DEDUPE_MS` | 0 (off) | A second `register` on the same socket inside this window is skipped. Recommended `5000`. |
| `SOCKET_PING_INTERVAL_MS` / `SOCKET_PING_TIMEOUT_MS` | 25000 / 20000 | Socket.IO defaults. |
| `SOCKET_MAX_HTTP_BUFFER_BYTES` | 1000000 | Socket.IO default. |
| `SOCKET_MAX_CONNECTIONS` | unset | Per replica. Refuses only *new* handshakes over the cap. |
| `SOCKET_EVENT_LIMIT_MODE` | `log` | `log` \| `enforce` \| `off`. Per-socket event bursts. |
| `SOCKET_STATS_LOG_MS` | 0 (off) | `socket_stats` log interval. Recommended `60000`. `/api/health/sockets` answers either way. |

---

## 11. Known limits at 2+ replicas

These are acceptable, but you should know about them.

- **Per-replica counters.** `/api/health/sockets`, `socket_stats` and the event-guard counts are per replica. Add them up across replicas yourself.
- **Technician OTP send limit is per process** (`technicianController.js`, 3 per hour per phone). With 2 replicas the effective ceiling is up to 6 per hour. This is an SMS cost, not a safety issue.
- **Technician approval cache is per process** (15 s, `requireApprovedTechnician.js`). A deactivated technician can keep working for up to 15 s on each replica. Same as today.
- **Admin map ordering.** Each replica batches the fixes it receives every 2 s. A technician's socket fix (one replica) and REST fix (the other) can arrive out of order, so a marker can jump back for one batch, until the next fix. Not fixed on purpose: `lastLocationAt` is the phone's GPS time and is only clamped against the future, so "newest wins" on it could freeze a marker for a phone whose clock runs slow. Measure this in the Phase 4 load test at 2 replicas. If it is visible, order by server receive time instead.
- **Redis is now on the presence path** in `shared`. A Redis outage cannot Offline anyone, but it delays Offlines and stops cross-replica emits (section 8).
- **Background workers are multi-replica safe.** No action is needed for:
  - the outbox (per-event atomic claim);
  - SOS escalation and payment reconciliation (Mongo leases);
  - the customer anonymiser (idempotent);
  - the presence sweeps (leases, in `single`/`shared` only; `legacy` must never run on 2 replicas, and the boot guard enforces this once `SINGLE_INSTANCE=false` is set at cutover).
