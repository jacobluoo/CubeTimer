// Minimal static server (cameras and ES modules need http://localhost, not file://).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { learned, reader } from './reader/read.mjs';
import { live } from './reader/live/live.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const port = process.env.PORT || 5173;

http.createServer(async (req, res) => {
  if (new URL(req.url, 'http://x').pathname === '/reader') return reader(req, res);
  if (new URL(req.url, 'http://x').pathname === '/learned') return learned(req, res);
  if (new URL(req.url, 'http://x').pathname === '/live') return live(req, res);
  try {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(root + path.sep)) throw new Error('outside root');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Cube timer: http://localhost:${port}`));
