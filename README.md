# Krikbuzz Live: AI-powered real-time cricket match centre

A full-stack cricket match centre. A demo match (`demo`) is bowled automatically by the server every 3 seconds (forever, independent of any browser). Fans watch a live scoreboard, read AI commentary, predict over totals, climb a leaderboard, chat, and ask an AI assistant questions that are answered from stored match data.

## Features

- Live scoreboard: runs, wickets, overs, run rate (legal-ball based), striker, non-striker, bowler, target and required rate in chases.
- Ball-by-ball feed with AI commentary (async; neutral fallback if the AI is down).
- Predictions: pick `0-5`, `6-10`, `11+` for the next over; exact = 10 pts, adjacent = 3 pts; locks when the over's first ball is bowled.
- Leaderboard, fan chat (5 messages / 10 seconds, AI moderation, fails closed), Ask the Match (database facts → LLM wording → validated).
- WebSocket live stream with gap-free, duplicate-free reconnect replay.
- JWT authentication, bcrypt password hashing, and `fan` / `admin` roles enforced on the server.

## Stack

React 18 + Vite + Tailwind 3 + React Router · Node 20+ / Express · `ws` · PostgreSQL (`pg`) · JWT + `bcryptjs` · Groq API (OpenAI-compatible, via `fetch`).

(`bcryptjs` is the pure-JS implementation of bcrypt: same hash format, no native build step on Render.)

## Folder structure

```text
client/src/{components,pages,hooks,services,context}   React app
server/src/{config,middleware,routes,services,utils}   Express app, simulator, hub, AI
server/migrations/                                     SQL schema (applied automatically on boot)
server/tests/                                          node:test suites
server/scripts/loadtest.js                             N-client WebSocket load test
ARCHITECTURE.md, README.md, render.yaml
```

## Run locally

Prerequisites: Node 20+, PostgreSQL 14+.

```bash
createdb krikbuzz
cd server && cp .env.example .env
# Edit DATABASE_URL and JWT_SECRET; optionally add GROQ_API_KEY
npm install
npm run dev

cd ../client && cp .env.example .env
# Leave blank locally; Vite proxies /api and /ws to :4000
npm install && npm run dev
# http://localhost:5173
```

Sign up in the UI, then open the match. To get an admin, set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `server/.env` (created on boot; signup can never create admins).

For local chat without a Groq key set `MODERATION_FAIL_MODE=local` (uses only the built-in word filter). Production default is `closed`.

## Environment variables (server)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon: use the direct, non-pooled string) |
| `JWT_SECRET` | Required in production |
| `CORS_ORIGINS` | Comma-separated allowed origins (also checked on WebSocket upgrade) |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI provider (without a key: fallback commentary, template answers) |
| `MODERATION_FAIL_MODE` | `closed` (default) or `local` (development only) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional seeded admin |
| `SIMULATOR_ENABLED`, `BALL_INTERVAL_MS`, `MATCH_OVERS` | Simulator (defaults: true, 3000, 20) |

Client: `VITE_API_URL`, `VITE_WS_URL` (production only, e.g. `https://<render-host>` and `wss://<render-host>`).

## API

| Method & path | Auth | Notes |
|---|---|---|
| `GET /api/health` | – | `{"status":"ok"}` |
| `POST /api/auth/signup` / `login` | – | → `{token, user:{id,name,role}}` (role always `fan` on signup) |
| `GET /api/matches` | – | List matches |
| `GET /api/matches/:id/balls?since=N` | – | Balls with `seq > N`, ascending → `{balls:[…]}`. Extras: `&limit=`, or `?last=60` for newest 60 |
| `GET /api/matches/:id/scoreboard` | – | Computed server-side |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; 409 if not the upcoming over / locked / duplicate |
| `GET /api/matches/:id/predictions/me` | fan | Upcoming over + my predictions |
| `GET /api/matches/:id/leaderboard` | – | Ordered by points |
| `GET/POST /api/matches/:id/chat` | POST: fan | 422 blocked, 429 rate-limited, 503 moderation down |
| `POST /api/matches/:id/ask` | fan | `{question}` → `{answer, source}` |
| `POST /api/matches/:id/simulate` | admin | `{balls: 1-30}`; 403 for fans |

`over` is 0-based (over 2, ball 3 = "2.3"); `ball` is 1-6. Wides/no-balls carry the pending legal-ball number and `legal:false`.

## WebSocket

`/ws?matchId=demo&since=<lastSeq>[&token=<jwt>]`.

Messages: `connected`, `ball` (`seq, innings, over, ball, runs, extras, wicket, legal, …`), `live` (replay finished), `commentary` (`seq, text`), `chat`, `over_scored`, `pong` / `error`.

Client may send `{"type":"ping"}`. Unknown match closes with code 4404.

## Tests

```bash
createdb krikbuzz_test
cd server && npm test
# 33 tests: unit, AI (stubbed LLM), WebSocket hub, full API integration against real Postgres
node scripts/loadtest.js ws://localhost:4000 50 20
# 50-client load test against a running server
```

The test DB is truncated on every run, so never point `TEST_DATABASE_URL` at real data.

## Deployment (Vercel + Render + Neon)

- Neon: create a project, copy the direct connection string.
- Render: new Blueprint from this repo (`render.yaml`), or a Web Service with root directory `server`. Set `DATABASE_URL`, `CORS_ORIGINS` (your Vercel URL), `GROQ_API_KEY`, and `ADMIN_*`. Migrations run on boot.
- Vercel: import the repo, root directory `client`, set `VITE_API_URL=https://<render-host>` and `VITE_WS_URL=wss://<render-host>`.
- Keep the demo alive: Render free instances sleep after around 15 minutes idle. Use an always-on plan, or an external monitor hitting `/api/health` every 5 minutes.

Verify from a second device: scores advance, and `GET /api/matches/demo/balls?since=0` keeps growing after you close your laptop.

Deployment URLs: add yours here after deploying. Screenshots: add after deploying (`docs/` folder).

## Verification status (honest)

Verified in a Linux sandbox with PostgreSQL 16: all 33 server tests pass; the real server ran the simulator; a 50-client load test received gap-free ordered streams (p95 ≈ 9 ms on localhost at 500 ms ball interval); the Vite proxy, signup → predict → chat → ask flow and the production client build work.

Not verified: live Groq calls (no key in the sandbox; AI paths are tested with stubbed LLMs and fallback paths), a real browser session (no UI automation was run), and the Vercel / Render / Neon deployment (needs your accounts).

## Known limitations

- Single-instance design: in-memory rate limiter, hub rooms and simulator loop. See `ARCHITECTURE.md` → Scalability. 100,000 concurrent fans is a design target, not a tested claim.
- Wickets are only generated on legal, non-extra deliveries; run-outs don't model batter crossing; the simulator uses fictional player names.
- The `balls` table grows around 29k rows/day at 3 seconds per ball; add pruning / archival for long-running deployments.
- JWT roles are read from the token (12-hour expiry); demoting an admin takes effect at token expiry.

---

## Development Progress

### Day 1 — Project Setup and Authentication (21 December 2026)

- Set up the Node.js and React development environment.
- Initialized the Git repository and connected the GitHub remote.
- Configured the PostgreSQL database.
- Created and applied the initial database migration.
- Configured environment variables and `.gitignore`.
- Implemented user signup and login using JWT authentication.
- Added password hashing using bcrypt.
- Created and verified the backend health API.
- Verified the matches API and demo match data.
- Installed frontend dependencies and started the React application.
- Verified the match dashboard after login.
- Confirmed automatic scoreboard and ball-by-ball updates.

### Day 2 — Match Simulator and Scoring

- Implemented and verified the automatic ball simulator.
- Added ball-by-ball scoring and innings management.
- Implemented legal-ball counting and over progression.
- Added run rate calculation based on legal deliveries.
- Implemented wicket counting and innings completion.
- Added scoreboard and ball-history API functionality.
- Verified automatic score updates in the frontend.
- Fixed the test environment configuration.
- Successfully executed all 33 backend tests.
- Committed the Day 2 implementation.

### Day 3 — WebSocket and Reconnection Replay (22 December 2026)

- Implemented and tested real-time WebSocket score broadcasting.
- Verified live score updates across multiple browser sessions.
- Implemented reconnection replay using the last received ball sequence.
- Added duplicate-free and gap-free replay handling.
- Created `server/scripts/reconnect-test.js`.
- Tested reconnection after 15 seconds of disconnection.
- Verified that missed balls were replayed in the correct order.
- Verified continued live updates after reconnection.
- Updated README with reconnection test instructions and results.
- Committed and pushed the Day 3 changes to GitHub.

**Reconnect Test Result:** PASS — no missing or duplicate balls.

### Day 4 — Predictions, Leaderboard, Fan Chat and AI (23 December 2026)

- Implemented and verified over-based prediction submission.
- Verified prediction locking when the first ball of an over is bowled.
- Tested duplicate prediction prevention.
- Verified prediction scoring: exact prediction = 10 points, adjacent = 3 points, incorrect = 0 points.
- Verified leaderboard ranking and points display.
- Tested fan chat message submission and display.
- Verified real-time chat broadcasting between two browser sessions.
- Tested chat moderation and rate limiting through automated tests.
- Verified Ask the Match AI responses using stored match data.
- Verified live scoreboard and ball-by-ball commentary in the browser.
- Re-ran the complete backend test suite.

**Automated Test Result:** 33 passed, 0 failed.

**Additional Verification:** WebSocket live delivery, chat broadcasting, reconnection replay and 50-client load testing passed their automated tests.
