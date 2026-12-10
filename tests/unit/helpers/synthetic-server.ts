import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Local synthetic HTTP server (127.0.0.1, random port) used ONLY by unit tests to
 * prove that guards stop requests before they leave the browser / client.
 * It records every request and WebSocket upgrade it receives.
 */
export interface SyntheticServer {
  url: string;
  received: Array<{ method: string; path: string }>;
  upgrades: string[];
  close: () => Promise<void>;
}

const PAGE = `<!doctype html><html><body><h1>synthetic</h1>
<form id="f" method="post" action="/api/form-submit"><input name="a" value="1"></form>
</body></html>`;

export async function startSyntheticServer(): Promise<SyntheticServer> {
  const received: SyntheticServer['received'] = [];
  const upgrades: string[] = [];
  const server = http.createServer((req, res) => {
    received.push({ method: req.method ?? '', path: req.url ?? '' });
    req.resume();
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(PAGE);
      return;
    }
    if (req.url?.startsWith('/api/redirect')) {
      res.writeHead(302, { location: '/api/danger-after-redirect' });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'sid=supersecretcookievalue' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  server.on('upgrade', (req, socket) => {
    upgrades.push(req.url ?? '');
    socket.destroy();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    received,
    upgrades,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
