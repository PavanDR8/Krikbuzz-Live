import { WebSocketServer } from 'ws';

/**
 * Attach /ws to an HTTP server.
 *  - Origin check: browsers must come from an allowed origin (non-browser clients send no Origin).
 *  - Optional ?token=<JWT>: if present it must be valid (identifies the fan); anonymous read-only viewing is allowed.
 */
export function attachWebSocket(server, hub, { allowedOrigins = [], verifyToken = () => null } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    const origin = req.headers.origin;
    if (origin && allowedOrigins.length && !allowedOrigins.includes(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    const token = url.searchParams.get('token');
    let user = null;
    if (token) {
      user = verifyToken(token);
      if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const since = Number(url.searchParams.get('since') ?? 0);
      hub.handleConnection(ws, { matchId: url.searchParams.get('matchId'), since, user });
    });
  });
  return wss;
}
