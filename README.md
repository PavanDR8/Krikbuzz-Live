# Krikbuzz Live: AI-powered real-time cricket match centre

A full-stack cricket match centre. A demo match (`demo`) is bowled automatically by the server every 3 seconds (forever, independent of any browser). Fans watch a live scoreboard, read AI commentary, predict over totals, climb a leaderboard, chat, and ask an AI assistant questions that are answered from stored match data.

## Features
- **Live scoreboard**: runs/wickets/overs/run rate (legal-ball based), striker, non-striker, bowler, target and required rate in chases
- **Ball-by-ball feed** with AI commentary (async; neutral fallback if the AI is down)
- **Predictions**: pick `0-5`, `6-10`, `11+` for the next over; exact = 10 pts, adjacent = 3 pts; locks when the over's first ball is bowled
- **Leaderboard**, **fan chat** (5 msgs / 10 s, AI moderation, fails closed), **Ask the Match** (database facts → LLM wording → validated)
- **WebSocket** live stream with gap-free, duplicate-free **reconnect replay**
- JWT auth, bcrypt, `fan`/`admin` roles enforced on the server

## Stack
React 18 + Vite + Tailwind 3 + React Router · Node 20+ / Express · `ws` · PostgreSQL (`pg`) · JWT + `bcryptjs` · Groq API (OpenAI-compatible, via `fetch`).
(`bcryptjs` is the pure-JS implementation of bcrypt: same hash format, no native build step on Render.)

## Folder structure
```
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
cd server && cp .env.example .env     # edit DATABASE_URL, JWT_SECRET; optional GROQ_API_KEY
npm install
npm run dev                           # migrates DB, seeds demo match, starts the simulator on :4000

cd ../client && cp .env.example .env  # leave blank locally; Vite proxies /api and /ws to :4000
npm install && npm run dev            # http://localhost:5173
```
Sign up in the UI, then open the match. To get an admin, set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `server/.env` (created on boot; signup can never create admins).
For local chat without a Groq key set `MODERATION_FAIL_MODE=local` (uses only the built-in word filter). Production default is `closed`.

### Environment variables (server)
| Var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon: use the **direct**, non-pooled string) |
| `JWT_SECRET` | Required in production |
| `CORS_ORIGINS` | Comma-separated allowed origins (also checked on WebSocket upgrade) |
| `GROQ_API_KEY`, `GROQ_MODEL` | AI provider (without a key: fallback commentary, template answers) |
| `MODERATION_FAIL_MODE` | `closed` (default) or `local` (dev only) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional seeded admin |
| `SIMULATOR_ENABLED`, `BALL_INTERVAL_MS`, `MATCH_OVERS` | Simulator (defaults: true, 3000, 20) |

Client: `VITE_API_URL`, `VITE_WS_URL` (production only, e.g. `https://…onrender.com` and `wss://…onrender.com`).

## API
| Method & path | Auth | Notes |
|---|---|---|
| `GET /api/health` | – | `{"status":"ok"}` |
| `POST /api/auth/signup` / `login` | – | → `{token, user:{id,name,role}}` (role always `fan` on signup) |
| `GET /api/matches` | – | list |
| `GET /api/matches/:id/balls?since=N` | – | balls with `seq > N`, ascending → `{balls:[…]}`. Extras: `&limit=`, or `?last=60` for the newest 60 |
| `GET /api/matches/:id/scoreboard` | – | computed server-side |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; 409 if not the upcoming over / locked / duplicate |
| `GET /api/matches/:id/predictions/me` | fan | upcoming over + my predictions |
| `GET /api/matches/:id/leaderboard` | – | ordered by points |
| `GET/POST /api/matches/:id/chat` | POST: fan | 422 blocked, 429 rate-limited, 503 moderation down |
| `POST /api/matches/:id/ask` | fan | `{question}` → `{answer, source}` |
| `POST /api/matches/:id/simulate` | **admin** | `{balls: 1-30}`; 403 for fans |

`over` is **0-based** (over 2, ball 3 = "2.3"); `ball` is 1-6. Wides/no-balls carry the pending legal-ball number and `legal:false`.

## WebSocket
`/ws?matchId=demo&since=<lastSeq>[&token=<jwt>]`. Messages: `connected`, `ball` (`seq, innings, over, ball, runs, extras, wicket, legal, …`), `live` (replay finished), `commentary` (`seq, text`), `chat`, `over_scored`, `pong`/`error`. Client may send `{"type":"ping"}`. Unknown match closes with code 4404.

## Tests
```bash
createdb krikbuzz_test            # tests use TEST_DATABASE_URL, default postgres://postgres:postgres@localhost:5432/krikbuzz_test
cd server && npm test             # 33 tests: unit, AI (stubbed LLM), WebSocket hub, full API integration against real Postgres
node scripts/loadtest.js ws://localhost:4000 50 20   # 50-client load test against a running server
```
The test DB is **truncated** on every run, so never point `TEST_DATABASE_URL` at real data.

## Deployment (Vercel + Render + Neon)
1. **Neon**: create a project, copy the *direct* connection string.
2. **Render**: new Blueprint from this repo (`render.yaml`), or a Web Service with root dir `server`. Set `DATABASE_URL`, `CORS_ORIGINS` (your Vercel URL), `GROQ_API_KEY`, `ADMIN_*`. Migrations run on boot.
3. **Vercel**: import the repo, root directory `client`, set `VITE_API_URL=https://<render-host>` and `VITE_WS_URL=wss://<render-host>`.
4. **Keep the demo alive**: Render free instances sleep after ~15 min idle. Use an always-on plan, or an external monitor hitting `/api/health` every 5 min.
5. Verify from a second device: scores advance, and `GET /api/matches/demo/balls?since=0` keeps growing after you close your laptop.

Deployment URLs: _add yours here after deploying._ Screenshots: _add after deploying (`docs/` folder)._

## Verification status (honest)
Verified in a Linux sandbox with PostgreSQL 16: all 33 server tests pass; the real server ran the simulator; a 50-client load test received gap-free ordered streams (p95 ≈ 9 ms on localhost at 500 ms ball interval); the Vite proxy, signup→predict→chat→ask flow and the production client build work.
**Not verified:** live Groq calls (no key in the sandbox; the AI paths are tested with stubbed LLMs and the fallback paths), a real browser session (no UI automation was run), and the Vercel/Render/Neon deployment (needs your accounts).

## Known limitations
- Single-instance design: in-memory rate limiter, hub rooms and simulator loop. See ARCHITECTURE.md → Scalability. 100,000 concurrent fans is a design target, **not** a tested claim.
- Wickets are only generated on legal, non-extra deliveries; run-outs don't model batter crossing; the simulator uses fictional player names.
- The `balls` table grows ~29k rows/day at 3 s/ball; add pruning/archival for long-running deployments.
- JWT roles are read from the token (12 h expiry); demoting an admin takes effect at token expiry.
---

## Development Progress

### Day 1 — Project Setup and Initial Verification

- Set up the Node.js and React development environment.
- Configured the PostgreSQL database.
- Successfully applied the database migration.
- Started the backend server successfully.
- Verified the backend health API.
- Verified the matches API and database records.
- Tested user signup and login with JWT authentication.
- Installed frontend dependencies and started the React application.
- Verified the match dashboard after login.
- Confirmed automatic score, over, and ball-by-ball commentary updates.
## Reconnect replay test
Run `node server/scripts/reconnect-test.js ws://localhost:4000 15` while the server is running.
The script receives live balls, disconnects for 15 s, reconnects with `since=<last seq>` and checks that
every missed ball arrives once and in order. Result on 22 Dec 2026: PASS
(live seq 5680-5682, replayed seq 5683-5689, no gaps, no duplicates).