\# Krikbuzz Live – Deployment Readiness



\## Project Stack

\- Frontend: React, Vite, Tailwind CSS

\- Backend: Node.js, Express

\- Real-time: WebSocket

\- Database: PostgreSQL (Neon)

\- Backend Hosting: Render

\- Frontend Hosting: Vercel



\## Verified Locally – 24 December 2026



\- Backend automated tests: 33 passed, 0 failed.

\- Frontend production build: successful.

\- Live scoreboard: verified.

\- Ball-by-ball updates: verified.

\- Two-tab WebSocket broadcasting: verified.

\- Fan chat: manually verified.

\- Predictions and leaderboard: manually verified.

\- Database migration system: inspected.

\- Render configuration: inspected.

\- Frontend API and WebSocket configuration: inspected.



\## Deployment Configuration



\### Render

\- Backend service configuration: `render.yaml`

\- Start command: `npm start`

\- Health check: `/api/health`

\- Required environment variables: `DATABASE\_URL`, `JWT\_SECRET`, `CORS\_ORIGINS`



\### Vercel

\- Frontend root directory: `client`

\- Build command: `npm run build`

\- Output directory: `dist`

\- Environment variables:

&#x20; - `VITE\_API\_URL`

&#x20; - `VITE\_WS\_URL`



\### Neon

\- PostgreSQL database connection through `DATABASE\_URL`.

\- SQL migrations are applied automatically during backend startup.



\## Pending Deployment Tasks



\- Create Neon production database.

\- Deploy backend to Render.

\- Configure production environment variables.

\- Deploy frontend to Vercel.

\- Configure frontend URL in Render CORS settings.

\- Verify live website, authentication, WebSocket, chat and predictions in production.

\- Verify reconnect replay on deployed website.



\## Important

Local verification does not mean production deployment is complete.



