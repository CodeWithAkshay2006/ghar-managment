import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Load .env / .env.local if present
for (const envFile of ['.env', '.env.local']) {
  const full = path.join(ROOT, envFile);
  if (fs.existsSync(full)) {
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function createResponseShim(nodeRes) {
  let statusCode = 200;
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    setHeader(k, v) {
      nodeRes.setHeader(k, v);
    },
    json(obj) {
      nodeRes.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
      nodeRes.end(JSON.stringify(obj));
    },
    send(body) {
      nodeRes.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
      nodeRes.end(String(body ?? ''));
    }
  };
}

const port = Number(process.env.PORT || 3000);

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath.startsWith('/api/')) {
    const fnName = urlPath.replace(/^\/api\//, '').replace(/[^a-zA-Z0-9_-]/g, '');
    const fnFile = path.join(ROOT, 'api', `${fnName}.js`);
    if (!fs.existsSync(fnFile)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    try {
      req.body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      req.body = rawBody;
    }

    const mod = await import(`file://${fnFile.replace(/\\/g, '/')}?t=${Date.now()}`);
    await mod.default(req, createResponseShim(res));
    return;
  }

  let filePath = path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Permissions-Policy': 'microphone=(self)'
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, () => {
  console.log(`Ghar Manager local server running at http://localhost:${port}`);
});
