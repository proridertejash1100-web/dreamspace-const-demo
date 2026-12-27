'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const FRAMES_DIR = path.join(ROOT_DIR, 'Touring_rooms_from_gate_fccbe416_t0-8.2-jpg-frames');
const ASSETS_DIR = path.join(ROOT_DIR, 'stitch_ref', 'images');
const DEFAULT_PORT = Number(process.env.PORT) || 3002;
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const FRAME_EXT_RE = /\.(jpe?g|png|webp)$/i;
const SAFE_FRAME_RE = /^[a-zA-Z0-9._-]+$/;

function extractFrameNumber(name) {
  const matches = name.match(/\d+/g);
  if (!matches) return Number.MAX_SAFE_INTEGER;
  return parseInt(matches[matches.length - 1], 10);
}

function discoverFrames() {
  if (!fs.existsSync(FRAMES_DIR)) return [];
  return fs
    .readdirSync(FRAMES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && FRAME_EXT_RE.test(entry.name))
    .map((entry) => {
      const fullPath = path.join(FRAMES_DIR, entry.name);
      const stat = fs.statSync(fullPath);
      return {
        name: entry.name,
        size: stat.size,
        mtimeMs: Math.floor(stat.mtimeMs),
        order: extractFrameNumber(entry.name),
      };
    })
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

const frames = discoverFrames();
const totalBytes = frames.reduce((sum, f) => sum + f.size, 0);

function sendError(res, code, message) {
  res.writeHead(code, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(message);
}

function streamFile(req, res, filePath, cacheControl) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendError(res, 404, 'Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const lastModified = stat.mtime.toUTCString();

    if (
      req.headers['if-none-match'] === etag ||
      (req.headers['if-modified-since'] &&
        new Date(req.headers['if-modified-since']).getTime() >=
          Math.floor(stat.mtimeMs / 1000) * 1000)
    ) {
      res.writeHead(304, {
        ETag: etag,
        'Last-Modified': lastModified,
        'Cache-Control': cacheControl,
      });
      res.end();
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Last-Modified': lastModified,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) sendError(res, 500, 'Internal Server Error');
      else res.destroy();
    });
    stream.pipe(res);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'Method Not Allowed');
      return;
    }

    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendError(res, 400, 'Bad Request');
      return;
    }

    const pathname = decodeURIComponent(url.pathname);

    if (pathname === '/api/frames') {
      const liveFrames = discoverFrames();
      const liveBytes = liveFrames.reduce((sum, f) => sum + f.size, 0);
      const payload = JSON.stringify({
        count: liveFrames.length,
        totalBytes: liveBytes,
        frames: liveFrames.map((f) => ({
          name: f.name,
          url: `/frames/${encodeURIComponent(f.name)}?v=${f.mtimeMs}`,
          size: f.size,
        })),
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(payload),
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(payload);
      return;
    }

    if (pathname.startsWith('/frames/')) {
      const fileName = pathname.slice('/frames/'.length);
      if (!fileName || fileName.includes('/') || fileName.includes('\\') || !SAFE_FRAME_RE.test(fileName)) {
        sendError(res, 400, 'Invalid frame path');
        return;
      }
      const targetPath = path.resolve(FRAMES_DIR, fileName);
      if (!targetPath.startsWith(path.resolve(FRAMES_DIR) + path.sep)) {
        sendError(res, 403, 'Forbidden');
        return;
      }
      streamFile(req, res, targetPath, 'public, max-age=31536000, immutable');
      return;
    }

    if (pathname.startsWith('/assets/')) {
      const fileName = pathname.slice('/assets/'.length);
      if (!fileName || fileName.includes('/') || fileName.includes('\\') || !SAFE_FRAME_RE.test(fileName)) {
        sendError(res, 400, 'Invalid asset path');
        return;
      }
      const targetPath = path.resolve(ASSETS_DIR, fileName);
      if (!targetPath.startsWith(path.resolve(ASSETS_DIR) + path.sep)) {
        sendError(res, 403, 'Forbidden');
        return;
      }
      streamFile(req, res, targetPath, 'public, max-age=31536000, immutable');
      return;
    }

    const relativePath = pathname === '/' ? '/index.html' : pathname;
    const resolvedPath = path.resolve(PUBLIC_DIR, '.' + relativePath);
    if (!resolvedPath.startsWith(path.resolve(PUBLIC_DIR) + path.sep)) {
      sendError(res, 403, 'Forbidden');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    streamFile(req, res, resolvedPath, ext === '.html' ? 'no-cache' : 'public, max-age=3600');
  });
}

function start(port, attempt = 0) {
  const server = createServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 10) {
      start(port + 1, attempt + 1);
      return;
    }
    console.error(err);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    console.log('');
    console.log('  Dreamspace Scroll Animation Server');
    console.log(`  URL:     http://${HOST}:${port}`);
    console.log(`  Frames:  ${frames.length} images (${(totalBytes / 1048576).toFixed(1)} MB)`);
    console.log('');
  });
}

start(DEFAULT_PORT);
