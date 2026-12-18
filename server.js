import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pairHandler from './api/pair.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const page = await readFile(path.join(root, 'index.html'));
const maxBodyBytes = 16 * 1024;

function send(res, status, body, contentType) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw new RangeError('Request body is too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createPortalServer() {
  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      send(res, 200, page, 'text/html; charset=utf-8');
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') {
      send(res, 200, 'ok', 'text/plain; charset=utf-8');
      return;
    }

    if (url.pathname === '/api/pair') {
      if (req.method !== 'POST') {
        send(res, 405, JSON.stringify({ error: 'Use POST for pairing requests.' }), 'application/json; charset=utf-8');
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        const status = error instanceof RangeError ? 413 : 400;
        const message = status === 413 ? error.message : 'Request body must be valid JSON.';
        send(res, status, JSON.stringify({ error: message }), 'application/json; charset=utf-8');
        return;
      }

      await pairHandler(
        { method: req.method, headers: req.headers, body },
        {
          setHeader(name, value) {
            res.setHeader(name, value);
          },
          end(bodyText) {
            res.statusCode ||= 200;
            res.end(bodyText);
          },
          set statusCode(code) {
            res.statusCode = code;
          },
        },
      );
      return;
    }

    send(res, 404, 'Not found', 'text/plain; charset=utf-8');
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const server = createPortalServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`[portal] listening on port ${port}`);
  });
}
