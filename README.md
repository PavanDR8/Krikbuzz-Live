# Krikbuzz Live: AI-powered real-time cricket match centre

A full-stack, AI-powered cricket match centre built with React, Node.js, Express, PostgreSQL and WebSockets.

A demo match (`demo`) is bowled automatically by the server every 3 seconds, independently of any browser session. Fans can follow the live scoreboard, read AI-generated commentary, predict over totals, compete on a leaderboard, chat with other fans and ask an AI assistant questions answered using stored match data.

## Live Deployment

- **Frontend (Vercel):** https://krikbuzz-live-phi-jet.vercel.app/
- **Backend (Render):** https://krikbuzz-live-zwdw.onrender.com
- **Health API:** https://krikbuzz-live-zwdw.onrender.com/api/health

## Features

- **Live scoreboard:** Runs, wickets, overs, run rate (legal-ball based), striker, non-striker, bowler, target and required run rate in chases.
- **Ball-by-ball feed:** Live delivery updates with AI-generated commentary and neutral fallback commentary when AI is unavailable.
- **Predictions:** Predict the next over's total using `0-5`, `6-10` or `11+` buckets. Exact prediction = 10 points, adjacent prediction = 3 points. Predictions lock when the over's first ball is bowled.
- **Leaderboard:** Fans compete based on prediction points.
- **Fan chat:** Real-time chat with rate limiting (5 messages per 10 seconds) and AI moderation.
- **Ask the Match:** Answers cricket questions using stored match data, with LLM-generated wording and response validation.
- **WebSocket live stream:** Real-time updates with gap-free, duplicate-free reconnection replay.
- **Authentication:** JWT authentication, bcrypt password hashing and server-enforced `fan` / `admin` roles.
- **Automatic simulator:** The server continuously generates demo match deliveries every 3 seconds without depending on an open browser.

## Technology Stack

- **Frontend:** React 18, Vite, Tailwind CSS 3, React Router
- **Backend:** Node.js 20+, Express
- **Real-time communication:** WebSocket (`ws`)
- **Database:** PostgreSQL (`pg`)
- **Authentication:** JWT and `bcryptjs`
- **AI integration:** Groq API using OpenAI-compatible Chat Completions through `fetch`
- **Deployment:** Vercel, Render and Neon PostgreSQL

`bcryptjs` is a pure-JavaScript implementation of bcrypt. It uses the compatible bcrypt hash format and does not require a native build step on Render.

## Folder Structure

```text
client/src/{components,pages,hooks,services,context}   React application
server/src/{config,middleware,routes,services,utils}   Express application, simulator, hub and AI
server/migrations/                                     SQL database migrations
server/tests/                                          Automated test suites
server/scripts/loadtest.js                             WebSocket load test
ARCHITECTURE.md                                        System architecture
README.md                                              Project documentation
render.yaml                                            Render deployment configuration
```

## Run Locally

### Prerequisites

- Node.js 20+
- PostgreSQL 14+
- npm

### 1. Create the database

```bash
createdb krikbuzz
```

### 2. Configure and start the backend

```bash
cd server
```

Create a `.env` file from `.env.example`.

On Windows CMD:

```cmd
copy .env.example .env
```

Configure the following environment variables in `server/.env`:

```env
PORT=4000
NODE_ENV=development
DATABASE_URL=postgres://postgres:postgres@localhost:5432/krikbuzz
JWT_SECRET=your-long-random-secret
CORS_ORIGINS=http://localhost:5173

GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=qwen/qwen3.8-27b

MODERATION_FAIL_MODE=local
SIMULATOR_ENABLED=true
BALL_INTERVAL_MS=3000
MATCH_OVERS=20
```

Install dependencies and start the backend:

```bash
npm install
npm run dev
```

The backend runs on:

```text
http://localhost:4000
```

Database migrations are applied automatically during server startup.

### 3. Configure and start the frontend

Open another terminal:

```bash
cd client
```

Create the frontend environment file:

```cmd
copy .env.example .env
```

For local development, leave `VITE_API_URL` and `VITE_WS_URL` blank if using the configured Vite proxy.

Install dependencies and start the frontend:

```bash
npm install
npm run dev
```

Open:

```text
http://localhost:5173
```

Sign up through the application and open the demo match.

### Admin Account

To create an admin account, configure `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env`.

The admin account is seeded during server startup. Public signup always creates a `fan` account and cannot create an admin.

## Environment Variables

### Server

| Variable | Purpose |
|---|---|
| `PORT` | Backend server port (default: 4000 locally) |
| `NODE_ENV` | Application environment |
| `DATABASE_URL` | PostgreSQL connection string; use the direct, non-pooled Neon connection string |
| `JWT_SECRET` | Secret used for JWT authentication; required in production |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins; also checked during WebSocket upgrades |
| `GROQ_API_KEY` | Groq API key for AI features |
| `GROQ_MODEL` | Groq model used for AI requests |
| `MODERATION_FAIL_MODE` | `closed` or `local`; controls moderation failure handling |
| `ADMIN_EMAIL` | Optional seeded admin email |
| `ADMIN_PASSWORD` | Optional seeded admin password |
| `SIMULATOR_ENABLED` | Enables or disables the automatic match simulator |
| `BALL_INTERVAL_MS` | Delay between simulated deliveries (default: 3000 ms) |
| `MATCH_OVERS` | Configured match overs (default: 20) |

### Client

| Variable | Purpose |
|---|---|
| `VITE_API_URL` | Production backend API URL |
| `VITE_WS_URL` | Production backend WebSocket URL |

For local development, the Vite proxy can handle `/api` and `/ws` requests.

For production, configure these variables with the deployed Render backend URL and its WebSocket URL.

## Groq AI Configuration and Troubleshooting

Krikbuzz Live integrates Groq for AI-powered commentary, fan chat moderation and Ask the Match.

### Current Model

The currently configured model is:

```env
GROQ_MODEL=qwen/qwen3.8-27b
```

The model was tested in Groq Playground using the cricket chat moderation prompt.

Test message:

```text
Great shot by Mumbai!
```

Expected moderation response:

```json
{
  "allowed": true,
  "reason": "Valid cricket commentary"
}
```

The model was subsequently configured in the Render production environment.

### Groq Issues Encountered During Integration

The following issues were encountered while testing different Groq models:

1. **`openai/gpt-oss-20b` — HTTP 429 (RPD)**

   The daily request limit was exhausted. Groq returned a rate-limit error because the available daily requests had been used.

2. **`openai/gpt-oss-safeguard-20b` — HTTP 429 (RPM)**

   The model had a limit of 3 requests per minute in the observed account limits. Requests exceeding this limit were temporarily rejected.

3. **`llama-3.1-8b-instant` — HTTP 404**

   The moderation request returned HTTP 404 during model testing.

4. **`qwen/qwen3.8-27b` — Tested and configured**

   The model returned a valid JSON moderation response in Groq Playground and was configured in the Render production environment.

### Moderation Failure Handling

The application supports two moderation failure modes:

**Local development:**

```env
MODERATION_FAIL_MODE=local
```

If the Groq moderation request fails, the application uses its built-in local blocked-word filter.

This is a limited fallback and does not provide complete AI moderation.

**Production environment:**

```env
MODERATION_FAIL_MODE=closed
```

If AI moderation is unavailable, the chat message is rejected with HTTP 503.

Production uses `closed` mode to prevent messages from bypassing AI moderation when the AI service is unavailable.

**Important:** `local` does not mean fully offline AI. When the Groq API key is configured, the application still attempts to use Groq. The local filter is only the fallback when the AI request fails.

Groq rate limits depend on the selected model and account limits. HTTP 429 errors should be investigated using the Groq Console's model limits and usage information.

## API Endpoints

| Method and Path | Authentication | Description |
|---|---|---|
| `GET /api/health` | Public | Health check; returns `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | Register a new fan |
| `POST /api/auth/login` | Public | Authenticate and receive JWT |
| `GET /api/matches` | Public | List available matches |
| `GET /api/matches/:id/balls?since=N` | Public | Retrieve balls with `seq > N`, in ascending order |
| `GET /api/matches/:id/scoreboard` | Public | Retrieve computed scoreboard |
| `POST /api/matches/:id/predictions` | Fan | Submit an over prediction |
| `GET /api/matches/:id/predictions/me` | Fan | Retrieve upcoming over and personal predictions |
| `GET /api/matches/:id/leaderboard` | Public | Retrieve prediction leaderboard |
| `GET /api/matches/:id/chat` | Public | Retrieve chat messages |
| `POST /api/matches/:id/chat` | Fan | Submit a moderated chat message |
| `POST /api/matches/:id/ask` | Fan | Ask a question about the match |
| `POST /api/matches/:id/simulate` | Admin | Manually simulate 1–30 deliveries |

### Important API Behaviour

- Chat returns HTTP 422 for blocked messages, HTTP 429 for rate limiting and HTTP 503 when moderation is unavailable in closed mode.
- Prediction submission returns HTTP 409 when the requested over is not upcoming, locked or duplicated.
- Public signup always assigns the `fan` role.
- The admin-only simulation endpoint rejects fan accounts with HTTP 403.

`over` is zero-based. For example, over 2, ball 3 is represented as `2.3`. Ball numbers range from 1 to 6.

Wides and no-balls carry the pending legal-ball number and use `legal:false`.

The balls endpoint supports additional query parameters such as `limit` and `last=60` to retrieve a limited or recent ball history.

## WebSocket

WebSocket endpoint:

```text
/ws?matchId=demo&since=<lastSeq>[&token=<jwt>]
```

Supported message types include:

- `connected`
- `ball`
- `live`
- `commentary`
- `chat`
- `over_scored`
- `pong`
- `error`

Ball messages include delivery information such as sequence, innings, over, ball, runs, extras, wicket and legal-ball status.

The client can send:

```json
{
  "type": "ping"
}
```

The server supports reconnect replay using the last received sequence number. This allows clients to catch up on missed balls without receiving duplicate or out-of-order replay events.

An unknown match closes the connection with WebSocket code `4404`.

## Tests and Load Testing

### Run Backend Tests

Create a test database:

```bash
createdb krikbuzz_test
```

Run the test suite:

```bash
cd server
npm test
```

The supplied project test suite covers unit tests, AI tests with a stubbed LLM, WebSocket hub tests and full API integration against PostgreSQL.

The project documentation reports 33 backend tests.

### WebSocket Load Test

With the backend running:

```bash
node scripts/loadtest.js ws://localhost:4000 50 20
```

This runs a 50-client WebSocket load test.

**Important:** The test database is truncated during test execution. Never point `TEST_DATABASE_URL` at production or real user data.

## Deployment: Vercel + Render + Neon

The application uses three deployment services.

### 1. Neon — PostgreSQL Database

- Create a PostgreSQL project in Neon.
- Copy the direct database connection string.
- Configure it as `DATABASE_URL` in Render.
- Use the direct, non-pooled connection string as required by the project configuration.

### 2. Render — Backend

- Connect the GitHub repository.
- Configure the backend service using `render.yaml` or set the service root directory to `server`.
- Configure environment variables:
  - `DATABASE_URL`
  - `JWT_SECRET`
  - `CORS_ORIGINS`
  - `GROQ_API_KEY`
  - `GROQ_MODEL`
  - `MODERATION_FAIL_MODE`
  - Optional admin credentials
- Database migrations run during server startup.

Production moderation should use:

```env
MODERATION_FAIL_MODE=closed
```

### 3. Vercel — Frontend

- Import the GitHub repository into Vercel.
- Set the root directory to `client`.
- Configure:

```env
VITE_API_URL=https://krikbuzz-live-zwdw.onrender.com
VITE_WS_URL=wss://krikbuzz-live-zwdw.onrender.com
```

- Deploy the frontend.

### Production Deployment URLs

| Service | URL |
|---|---|
| Frontend | https://krikbuzz-live-phi-jet.vercel.app/ |
| Backend | https://krikbuzz-live-zwdw.onrender.com |
| Health Check | https://krikbuzz-live-zwdw.onrender.com/api/health |

### Deployment Notes

Render free instances may sleep after a period of inactivity. An always-on plan or an external health monitor may be required for continuous availability.

To verify the live deployment, check the health endpoint and confirm that the scoreboard and ball history continue updating.

The demo match simulator runs on the backend independently of browser sessions, subject to the hosting service remaining active.

## Verification Status

### Verified During Local Development

- PostgreSQL database migration and backend startup.
- Backend health API and demo match API.
- User signup and login.
- Automatic match simulation and live scoreboard updates.
- Ball-by-ball scoring and innings progression.
- WebSocket live broadcasting and reconnection replay.
- Prediction submission, locking and scoring.
- Leaderboard functionality.
- Fan chat and moderation-related automated tests.
- Ask the Match responses using stored match data.
- Backend automated test suite reported as 33 passing tests.
- WebSocket load testing was included in the supplied project verification.

### Verified During Production Testing

- Vercel frontend deployment.
- Render backend deployment.
- Live scoreboard and automatic ball-by-ball updates in the browser.
- Prediction submission and leaderboard display.
- Fan chat message submission and display.
- Ask the Match responses using stored match data.
- Groq model selection and configuration in Render.
- Groq Playground moderation response for the test message.

**Verification note:** Playground testing confirms the selected model's test response, not every possible moderation case. Production reliability and rate limits remain dependent on Groq API availability and account limits.

## Known Limitations

- **Single-instance design:** Rate limiting, WebSocket hub rooms and the simulator loop use in-memory state. See `ARCHITECTURE.md` → Scalability.
- **Scalability target:** 100,000 concurrent fans is a design target, not a verified load-test result.
- **Simulator:** Wickets are generated only on legal, non-extra deliveries. Run-outs do not model batter crossing.
- **Fictional players:** The simulator uses fictional player names and generated match events.
- **Database growth:** The `balls` table may grow by approximately 29,000 rows per day at a 3-second delivery interval. Long-running deployments may need pruning or archival.
- **JWT roles:** Roles are read from the JWT token, which expires after 12 hours. Admin demotion takes effect when the existing token expires.
- **AI dependency:** Groq-powered features require an available API connection and are subject to model-specific rate limits.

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

### Day 5 — Groq AI Integration and Production Configuration (26 December 2026)

- Investigated Groq API rate-limit errors during moderation integration.
- Identified daily request limit exhaustion with `openai/gpt-oss-20b`.
- Identified the 3 RPM limit affecting `openai/gpt-oss-safeguard-20b`.
- Investigated the HTTP 404 response from `llama-3.1-8b-instant`.
- Tested `qwen/qwen3.8-27b` in Groq Playground using a cricket chat moderation prompt.
- Configured `qwen/qwen3.8-27b` in the Render production environment.
- Kept production moderation in `closed` mode.
- Verified the deployed frontend's scoreboard, predictions, leaderboard, fan chat and Ask the Match features.

---

## Project Summary

Krikbuzz Live demonstrates a full-stack real-time cricket application with automated match simulation, PostgreSQL persistence, WebSocket-based live updates, user authentication, predictions, leaderboard, fan chat and Groq-powered AI features.

The project covers frontend and backend development, API integration, database management, real-time communication, AI integration, testing and cloud deployment using Vercel, Render and Neon.