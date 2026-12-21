# Architecture

## System
```
React (Vite) ──REST──▶ Express ──▶ services ──▶ PostgreSQL (Neon)
      └────WebSocket────▶ ws hub ◀── event bus ◀── simulator / chat / commentary
```
Server owns all business logic (scoring, locking, moderation, AI facts). The client only renders and re-fetches `/scoreboard` after each ball.

Key modules (`server/src`): `utils/cricket.js` (pure rules, unit-tested), `services/simulator.js`, `services/hub.js` + `wsServer.js`, `services/predictions.js`, `services/chat.js`, `services/ai/{llm,commentary,moderation,ask}.js`, `services/liveState.js` (rebuilds innings state from the DB), `services/wiring.js` (bus → hub).

## Database
`users` ─< `predictions` >─ `matches` ─< `balls` ─1:1─ `commentary`; `users` ─< `chat_messages` >─ `matches`.
Constraints: `users.email` unique; `balls (match_id, seq)` unique; `predictions (user_id, match_id, innings, over)` unique; FKs with cascade; CHECKs on role, bucket, extra_type. Indexes: `balls(match_id, innings, over)`, `predictions(match_id, innings, over)`, `predictions(match_id, user_id)`, `chat_messages(match_id, id DESC)`. `predictions.points` is NULL until scored. Migrations (`migrations/*.sql`) are tracked in `schema_migrations` and applied on boot under an advisory lock.

## Authentication
Signup hashes with bcrypt and always inserts role `fan` (any `role` in the body is ignored). Login returns a 12 h JWT `{sub, role, name}`. `requireAuth` verifies the bearer token; `requireRole('admin')` returns 403. The only admin is seeded from env vars. WebSocket upgrades check `Origin` against `CORS_ORIGINS` and, if a `token` is supplied, verify it (viewing is public/read-only).

## Ball simulator
One `Simulator` per process, started once (`start()` is idempotent). Each tick calls `bowl()`, which is serialised through a promise chain, so timer ticks and admin `/simulate` calls can never interleave or reuse a `seq`. State is rebuilt from the DB on boot (replay of the current innings), so restarts resume seamlessly. Each delivery is one transaction: insert ball → update match → score the over if it just finished. In-memory state advances only after commit; events (`ball`, `over_scored`) are emitted after commit. The match loops forever: innings numbers keep increasing (odd = team A bats, even = team B chases a target). `over` is 0-based; wides/no-balls are `legal:false` and don't advance the legal-ball counter; overs/run rate derive from legal balls (`33 balls → 5.3 overs`, `RR = runs ÷ (balls/6)`).

## WebSocket broadcasting and reconnect
Rooms per match. Slow consumers (`bufferedAmount` > 1 MB) are terminated (backpressure); a 30 s ping/pong sweep removes dead sockets.
Reconnect algorithm (`hub.handleConnection`): **register in buffering mode → page through stored balls with `seq > since` → sort & drain the live buffer skipping `seq ≤ lastSeq` → switch to live**. Registration happens before the replay query, so any ball committed after that is buffered; any ball committed before is in the query; duplicates are dropped by `lastSeq`. The final drain and mode switch are synchronous, so nothing can slip between them. The client stores the last processed `seq` and reconnects with exponential backoff.

## Prediction scoring
Only the *upcoming* over is predictable. Insert is `INSERT … SELECT … WHERE NOT EXISTS (ball in that over)`, atomic with the lock check. When an over finishes (6th legal ball, or innings end) `scoreOver` runs **inside the ball transaction**: it selects unscored predictions `FOR UPDATE`, awards 10/3/0 by bucket distance, and updates only rows with `points IS NULL` (no double scoring). If the innings ends early, predictions for overs that will never be bowled are voided at 0 points. An `over_scored` event tells clients to refresh the leaderboard.

## AI architecture
- **Commentary**: after a ball is stored and broadcast, a bounded queue (concurrency 2, max 100) asks the LLM for one line from the delivery facts only. Output is validated (no wicket/four/six claims that contradict the data); otherwise a deterministic fallback line is stored (`status='fallback'`). Overload → fallback directly. Never blocks scoring.
- **Moderation**: deterministic word filter first, then LLM JSON verdict; if the LLM is unavailable the message is **rejected with 503** (fail closed).
- **Ask the Match**: rule-based intent detection → SQL/JS stats from stored balls → LLM only phrases an answer from those facts → every number in the answer must occur in the facts, else the database-generated template answer is returned. Unknown questions and empty data (distinguished from zero) produce an explicit "not enough match data" refusal.

## Scalability strategy (design, not yet load-proven)
Current limits are single-process: simulator loop, hub rooms, in-memory rate limiter. To scale out: (1) elect a single simulator leader (Postgres advisory lock or a dedicated worker); (2) publish events through **Redis Pub/Sub** so every instance broadcasts to its own sockets; (3) move rate limiting to Redis; (4) put instances behind a load balancer with sticky-free WebSockets (replay makes reconnects safe); (5) serialise each event once and fan out the same string; (6) cache `/scoreboard` for ~1 s and `?since` pages in Redis; (7) queue AI jobs externally with rate-limit-aware workers; (8) size the `pg` pool per instance and add read replicas for leaderboards. Only the 50-client test has actually been run.
