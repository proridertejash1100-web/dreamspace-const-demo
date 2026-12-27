'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const FRAMES_DIR = path.join(ROOT_DIR, 'Touring_rooms_from_gate_fccbe416_t0-8.2-jpg-frames');
const ASSETS_DIR = path.join(ROOT_DIR, 'stitch_ref', 'images');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_FRAMES_DIR = path.join(DIST_DIR, 'frames');
const DIST_ASSETS_DIR = path.join(DIST_DIR, 'assets');
const DIST_API_DIR = path.join(DIST_DIR, 'api');

const FRAME_EXT_RE = /\.(jpe?g|png|webp)$/i;

function extractFrameNumber(name) {
  const matches = name.match(/\d+/g);
  if (!matches) return Number.MAX_SAFE_INTEGER;
  return parseInt(matches[matches.length - 1], 10);
}

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyDirFiles(src, dest, filterFn) {
  if (!fs.existsSync(src)) return [];
  fs.mkdirSync(dest, { recursive: true });
  const copied = [];
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (filterFn && !filterFn(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    fs.copyFileSync(from, to);
    const stat = fs.statSync(from);
    copied.push({ name: entry.name, size: stat.size });
  }
  return copied;
}

resetDir(DIST_DIR);

// 1. Static frontend files
const publicFiles = copyDirFiles(PUBLIC_DIR, DIST_DIR);

// 2. Watermark-free scroll frames sorted numerically
const frames = copyDirFiles(FRAMES_DIR, DIST_FRAMES_DIR, (name) => FRAME_EXT_RE.test(name))
  .map((f) => ({ ...f, order: extractFrameNumber(f.name) }))
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

// 3. Stitch plot gallery images
const assets = copyDirFiles(ASSETS_DIR, DIST_ASSETS_DIR);

// 4. Static JSON manifest served at /api/frames via netlify.toml rewrite
fs.mkdirSync(DIST_API_DIR, { recursive: true });
const totalBytes = frames.reduce((sum, f) => sum + f.size, 0);
const manifest = {
  count: frames.length,
  totalBytes,
  frames: frames.map((f) => ({
    name: f.name,
    url: `/frames/${encodeURIComponent(f.name)}`,
    size: f.size,
  })),
};
fs.writeFileSync(path.join(DIST_API_DIR, 'frames.json'), JSON.stringify(manifest));

console.log(
  `Built dist/: ${publicFiles.length} public files, ${frames.length} frames (${(
    totalBytes / 1048576
  ).toFixed(2)} MB), ${assets.length} assets, /api/frames.json`
);
