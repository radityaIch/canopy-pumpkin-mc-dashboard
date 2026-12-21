#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const blueMap = require('./bluemap');
const { worldStamp } = require('./snapshot-world');
const { svgMap } = require('./terrain');

const ROOT = path.resolve(__dirname, '..', 'pumpkin-server');
const PUBLIC = path.join(__dirname, 'public');
const CONFIG = path.join(ROOT, 'pumpkin.toml');
const MAP_DATA = path.join(ROOT, 'plugins', 'data', 'map-bridge');
function pumpkinBinary() {
  const patched = path.join(ROOT, 'pumpkin-beacon');
  return fs.existsSync(patched) ? patched : path.join(ROOT, 'pumpkin');
}
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
const PORT = Number(process.env.PORT || process.env.DASHBOARD_PORT || 4173);
const publicOrigin = process.env.DASHBOARD_ORIGIN ? new URL(process.env.DASHBOARD_ORIGIN).origin : null;
const { DASHBOARD_USER: user, DASHBOARD_PASSWORD: password } = process.env;
if (!user || user.includes(':') || !password) {
  throw new Error('Set DASHBOARD_USER (without a colon) and DASHBOARD_PASSWORD before starting Canopy.');
}
const digest = value => crypto.createHash('sha256').update(value).digest();
const expectedAuth = digest('Basic ' + Buffer.from(`${user}:${password}`).toString('base64'));
// Keep admin credentials out of Pumpkin and snapshot subprocess environments.
delete process.env.DASHBOARD_USER;
delete process.env.DASHBOARD_PASSWORD;
const playitSecret = process.env.PLAYIT_SECRET_KEY;
delete process.env.PLAYIT_SECRET_KEY;
let tunnel = null;

function startTunnel() {
  if (!playitSecret) return;
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'canopy-playit-'));
  const key = path.join(dir, 'agent.key');
  fs.writeFileSync(key, playitSecret, { mode: 0o600 });
  tunnel = spawn(path.join(ROOT, 'playit'), ['--secret-path', key, '--socket-path', path.join(dir, 'agent.sock')], {
    cwd: dir, stdio: ['ignore', 'inherit', 'inherit'],
  });
  tunnel.on('error', err => console.error(`Cannot start playit agent: ${err.message}`));
  tunnel.on('close', (code, signal) => {
    tunnel = null;
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`Playit agent stopped (${signal || code}).`);
  });
}
const TERRAIN_CACHE = path.join(__dirname, 'cache', 'terrain');
const ACTIVE_SNAPSHOT_FILE = path.join(TERRAIN_CACHE, 'active.json');
let child = null;
let stopping = false;
let output = [];
let activeSnapshot = null;
let snapshotProcess = null;
let lastSnapshotAttempt = 0;
let snapshotFailure = null;
let nextStampCheck = 0;
let checkedWorld = '';
let lastBridgeRequest = 0;
function isManagedSnapshot(dir) {
  const resolved = path.resolve(dir || '');
  return path.dirname(resolved) === TERRAIN_CACHE && path.basename(resolved).startsWith('snapshot-');
}

try {
  const saved = JSON.parse(fs.readFileSync(ACTIVE_SNAPSHOT_FILE, 'utf8'));
  if (saved.worldPath === path.join(saved.rootDir, saved.worldName) && isManagedSnapshot(saved.rootDir) && fs.existsSync(saved.worldPath)) activeSnapshot = saved;
} catch {}

function readConfig() { return fs.readFileSync(CONFIG, 'utf8'); }
function scalar(doc, section, key) {
  const lines = doc.split(/\r?\n/);
  let active = section === '';
  for (const line of lines) {
    const header = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (header) { active = header[1] === section; continue; }
    if (!active) continue;
    const match = line.match(new RegExp('^\\s*' + key + '\\s*=\\s*(.*?)\\s*(?:#.*)?$'));
    if (match) return match[1].replace(/^"|"$/g, '');
  }
  return '';
}
function setValue(doc, section, key, value) {
  const lines = doc.split(/\r?\n/);
  let active = section === '';
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i].match(/^\s*\[([^\]]+)\]\s*$/);
    if (header) { active = header[1] === section; continue; }
    if (active && new RegExp('^\\s*' + key + '\\s*=').test(lines[i])) {
      lines[i] = `${key} = ${value}`;
      return lines.join('\n');
    }
  }
  throw new Error(`Setting ${section}.${key} was not found`);
}
function writeConfig(doc) { fs.writeFileSync(CONFIG, doc, { mode: 0o600 }); }
function addLog(data) {
  output.push(...String(data).split(/\r?\n/).filter(Boolean));
  if (output.length > 300) output = output.slice(-300);
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function jsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 16384) reject(new Error('Request too large')); });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function isRunning() { return Boolean(child && child.exitCode === null && !child.killed); }
function snapshot() {
  const doc = readConfig();
  let version, javaVersion, protocol;
  try {
    const log = fs.readFileSync(path.join(ROOT, 'logs', 'latest.log'), 'utf8');
    const build = log.match(/Starting Pumpkin (\S+).*?Java Minecraft \(Protocol (\d+)\)/);
    if (build) {
      version = build[1];
      javaVersion = version.match(/\+([\d.]+)-/)?.[1];
      protocol = build[2];
    }
  } catch {}
  const live = bridgeData();
  return {
    running: isRunning(), version, javaVersion, protocol,
    world: scalar(doc, '', 'default_level_name'), seed: scalar(doc, '', 'seed'),
    motd: scalar(doc, 'networking.java', 'motd'),
    players: live.players, online: live.available ? live.players.length : null,
    maxPlayers: Number(scalar(doc, 'networking.java', 'max_players')) || null, logs: output.slice(-120),
    config: {
      difficulty: scalar(doc, '', 'default_difficulty'), gamemode: scalar(doc, '', 'default_gamemode'),
      hardcore: scalar(doc, '', 'hardcore') === 'true', allow_nether: scalar(doc, '', 'allow_nether') === 'true',
      allow_end: scalar(doc, '', 'allow_end') === 'true', view_distance: Number(scalar(doc, 'networking.java', 'view_distance')) || 10,
      simulation_distance: Number(scalar(doc, 'networking.java', 'simulation_distance')) || 10,
    },
    plugins: fs.readdirSync(path.join(ROOT, 'plugins')).filter(name => name.endsWith('.wasm')),
  };
}
function ensureTerrainSnapshot(worldName) {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(worldName)) return;
  if (blueMap.busy() || snapshotProcess) return;
  if (worldName === checkedWorld && Date.now() < nextStampCheck) return;
  checkedWorld = worldName;
  nextStampCheck = Date.now() + 10000;
  const worldPath = path.join(ROOT, worldName);
  if (!fs.existsSync(path.join(worldPath, 'level.dat'))) {
    snapshotFailure = { world: worldName, message: 'Waiting for Pumpkin to save the world.' };
    return;
  }
  let stamp; try { stamp = worldStamp(worldPath); } catch { return; }
  if (activeSnapshot?.worldName === worldName && activeSnapshot.sourceStamp === stamp) return;
  if (snapshotProcess || Date.now() - lastSnapshotAttempt < 10000) return;
  lastSnapshotAttempt = Date.now();
  snapshotFailure = null;
  fs.mkdirSync(TERRAIN_CACHE, { recursive: true });
  const id = `snapshot-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const rootDir = path.join(TERRAIN_CACHE, id);
  snapshotProcess = spawn(process.execPath, [
    path.join(__dirname, 'snapshot-world.js'), worldPath, CONFIG, pumpkinBinary(), rootDir, worldName, stamp,
  ], { cwd: ROOT, stdio: 'ignore' });
  const processRef = snapshotProcess;
  processRef.on('error', () => { if (snapshotProcess === processRef) snapshotProcess = null; });
  processRef.on('exit', code => {
    if (snapshotProcess !== processRef) return;
    snapshotProcess = null;
    if (code === 3) {
      fs.rmSync(rootDir, { recursive: true, force: true });
      return;
    }
    if (code !== 0 || !fs.existsSync(path.join(rootDir, 'READY.json'))) {
      snapshotFailure = { world: worldName, message: 'Snapshot conversion failed. Check Pumpkin and disk space.' };
      addLog(snapshotFailure.message);
      if (isManagedSnapshot(rootDir)) fs.rmSync(rootDir, {force:true, recursive:true});
      return;
    }
    const previous = activeSnapshot;
    activeSnapshot = { id, rootDir, worldPath: path.join(rootDir, worldName), worldName, sourceStamp: stamp };
    try { fs.writeFileSync(ACTIVE_SNAPSHOT_FILE, JSON.stringify(activeSnapshot), { mode: 0o600 }); } catch {}
    if (previous?.rootDir !== rootDir && isManagedSnapshot(previous?.rootDir)) {
      try { fs.rmSync(previous.rootDir, { recursive: true, force: true }); } catch {}
    }
  });
}
function runServer() {
  if (isRunning()) return;
  output = [];
  stopping = false;
  child = spawn(pumpkinBinary(), [], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdout.on('data', addLog);
  child.stderr.on('data', addLog);
  child.on('error', err => { addLog(`Could not start server: ${err.message}`); child = null; });
  child.on('exit', (code, signal) => {
    addLog(`Server stopped (${signal || `exit ${code}`})`);
    child = null;
    stopping = false;
  });
}
function stopServer() {
  if (!isRunning() || stopping) return;
  stopping = true;
  try { child.stdin.write('stop\n'); } catch {}
  setTimeout(() => { if (isRunning() && stopping) child.kill('SIGINT'); }, 8000).unref();
}

function bridgeData() {
  const installed = fs.existsSync(path.join(ROOT, 'plugins', 'map-bridge.wasm'));
  const state = { installed, running: isRunning(), available: false, worlds: [], players: [], updated_at_ms: null };
  if (!installed || !state.running) return state;
  const now = Date.now();
  try {
    if (now - lastBridgeRequest >= 1000) {
      fs.mkdirSync(MAP_DATA, { recursive: true });
      const request = { version: 1, request: crypto.randomUUID(), expires_at_ms: now + 5000, refresh_hz: 2 };
      const tmp = path.join(MAP_DATA, 'request.json.tmp');
      fs.writeFileSync(tmp, JSON.stringify(request), { mode: 0o600 });
      fs.renameSync(tmp, path.join(MAP_DATA, 'request.json'));
      lastBridgeRequest = now;
    }
    const live = JSON.parse(fs.readFileSync(path.join(MAP_DATA, 'live.json'), 'utf8'));
    const age = now - live.updated_at_ms;
    if (live.version === 1 && live.complete !== false && age >= 0 && age < 5000 && Array.isArray(live.players) && Array.isArray(live.worlds)) {
      Object.assign(state, { available: true, players: live.players, worlds: live.worlds, updated_at_ms: live.updated_at_ms });
    }
  } catch { /* The bridge may not have published its first sample yet. */ }
  return state;
}

const server = http.createServer(async (req, res) => {
  // Only these fixed player resources are public. All admin routes require login.
  const pathname = req.url.split('?', 1)[0];
  const packName = 'Canopy-Minimap-26.4.mrpack';
  const guide = pathname === '/panduan' || pathname === '/panduan/';
  const download = pathname === `/panduan/${packName}`;
  if ((guide || download) && (req.method === 'GET' || req.method === 'HEAD')) {
    try {
      const file = guide ? path.join(__dirname, 'player-guide.html') : path.join(__dirname, '..', 'client', packName);
      const body = await fs.promises.readFile(file);
      if (download) res.setHeader('Content-Disposition', `attachment; filename="${packName}"`);
      res.writeHead(200, {
        'Content-Type': guide ? 'text/html; charset=utf-8' : 'application/octet-stream',
        'Content-Length': body.length, 'X-Content-Type-Options': 'nosniff',
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      return send(res, 404, { error: 'Berkas panduan tidak tersedia.' });
    }
  }
  if (!crypto.timingSafeEqual(expectedAuth, digest(req.headers.authorization || ''))) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Canopy Admin", charset="UTF-8"');
    return send(res, 401, { error: 'Admin login required' });
  }
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (req.method !== 'GET') {
      const site = req.headers['sec-fetch-site'];
      if (site === 'cross-site' || site === 'same-site') return send(res, 403, { error: 'Cross-origin request refused' });
      // Fetch Metadata describes the browser-facing origin even when the proxy rewrites Host.
      if (req.headers.origin && (publicOrigin || site !== 'same-origin')) {
        const origin = req.headers.origin;
        const allowed = publicOrigin ? origin === publicOrigin :
          [ `https://${req.headers.host}`, `http://${req.headers.host}` ].includes(origin);
        if (!allowed) return send(res, 403, { error: 'Cross-origin request refused' });
      }
    }
    if (url.pathname === '/api/status' && req.method === 'GET') return send(res, 200, snapshot());
    if (url.pathname === '/api/map' && req.method === 'GET') {
      const world = scalar(readConfig(), '', 'default_level_name');
      if (isRunning()) ensureTerrainSnapshot(world);
      return send(res, 200, { ...bridgeData(), terrain_revision: activeSnapshot?.worldName === world ? activeSnapshot.id : 'pending' });
    }
    if (url.pathname === '/api/bluemap' && req.method === 'GET') {
      const world = scalar(readConfig(), '', 'default_level_name');
      if (blueMap.configured()) {
        ensureTerrainSnapshot(world);
        if (!snapshotProcess && activeSnapshot?.worldName === world) blueMap.start(activeSnapshot, addLog);
      }
      const live = bridgeData();
      const map = blueMap.status(world);
      return send(res, 200, { ...map, world, players: live.players, online: live.available ? live.players.length : null,
        installed: live.installed, running: live.running,
        error: map.error || (snapshotFailure?.world === world ? snapshotFailure.message : '') });
    }
    if (url.pathname.startsWith('/bluemap/') && req.method === 'GET') {
      return blueMap.serve(url.pathname, scalar(readConfig(), '', 'default_level_name'), bridgeData, res);
    }
    if (url.pathname === '/api/terrain-map.svg' && req.method === 'GET') {
      const world = scalar(readConfig(), '', 'default_level_name');
      const dimension = (url.searchParams.get('dimension') || 'overworld').replace(/^minecraft:/, '');
      const bx = Number(url.searchParams.get('bx') || 0), bz = Number(url.searchParams.get('bz') || 0);
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(world) || !Number.isSafeInteger(bx) || !Number.isSafeInteger(bz) || Math.abs(bx) > 60000000 || Math.abs(bz) > 60000000) throw new Error('Invalid terrain request');
      ensureTerrainSnapshot(world);
      const sourcePath = activeSnapshot?.worldName === world ? activeSnapshot.worldPath : path.join(ROOT, world);
      const svg = svgMap(sourcePath, dimension, bx, bz);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(svg);
    }
    if (url.pathname === '/api/server/start' && req.method === 'POST') { runServer(); return send(res, 200, { ok: true }); }
    if (url.pathname === '/api/server/stop' && req.method === 'POST') { stopServer(); return send(res, 200, { ok: true }); }
    if (url.pathname === '/api/settings' && req.method === 'PUT') {
      if (isRunning()) return send(res, 409, { error: 'Stop the server before changing settings.' });
      const b = await jsonBody(req);
      if (!['Peaceful', 'Easy', 'Normal', 'Hard'].includes(b.difficulty)) throw new Error('Invalid difficulty');
      if (!['Survival', 'Creative', 'Adventure', 'Spectator'].includes(b.gamemode)) throw new Error('Invalid game mode');
      const view = Number(b.view_distance), sim = Number(b.simulation_distance);
      if (!Number.isInteger(view) || view < 2 || view > 32 || !Number.isInteger(sim) || sim < 2 || sim > 32) throw new Error('Distances must be whole numbers from 2 to 32');
      let doc = readConfig();
      doc = setValue(doc, '', 'default_difficulty', JSON.stringify(b.difficulty));
      doc = setValue(doc, '', 'default_gamemode', JSON.stringify(b.gamemode));
      doc = setValue(doc, '', 'hardcore', String(Boolean(b.hardcore)));
      doc = setValue(doc, '', 'allow_nether', String(Boolean(b.allow_nether)));
      doc = setValue(doc, '', 'allow_end', String(Boolean(b.allow_end)));
      doc = setValue(doc, 'networking.java', 'view_distance', String(view));
      doc = setValue(doc, 'networking.java', 'simulation_distance', String(sim));
      writeConfig(doc);
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/world' && req.method === 'POST') {
      if (isRunning()) return send(res, 409, { error: 'Stop the server before creating a world.' });
      const b = await jsonBody(req);
      const name = String(b.name || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name)) throw new Error('Use 1–32 letters, numbers, underscores, or hyphens for the world name.');
      if (fs.existsSync(path.join(ROOT, name))) throw new Error('That world folder already exists; choose a different name to protect existing data.');
      const seed = b.seed === '' || b.seed == null ? crypto.randomBytes(8).readBigInt64BE().toString() : b.seed;
      if (typeof seed !== 'string' || !/^-?\d{1,19}$/.test(seed) || BigInt.asIntN(64, BigInt(seed)) !== BigInt(seed)) {
        throw new Error('Enter a signed 64-bit seed, or leave it blank for a random seed.');
      }
      let doc = readConfig();
      doc = setValue(doc, '', 'seed', JSON.stringify(seed));
      doc = setValue(doc, '', 'default_level_name', JSON.stringify(name));
      writeConfig(doc);
      return send(res, 200, { ok: true, world: name, seed });
    }
    if (url.pathname === '/api/command' && req.method === 'POST') {
      if (!isRunning()) return send(res, 409, { error: 'Start the server before sending a command.' });
      const b = await jsonBody(req);
      const command = String(b.command || '').trim();
      if (!command || command.length > 500 || /[\r\n\0]/.test(command)) throw new Error('Enter one command (maximum 500 characters).');
      child.stdin.write(command.replace(/^\//, '') + '\n');
      return send(res, 200, { ok: true });
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    const file = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
    const full = path.join(PUBLIC, file);
    if (!fs.existsSync(full)) { res.writeHead(404); return res.end('Not found'); }
    const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html';
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(full).pipe(res);
  } catch (err) { send(res, 400, { error: err.message || 'Request failed' }); }
});

server.listen(PORT, HOST, () => {
  console.log(`Pumpkin dashboard: http://${HOST}:${PORT}`);
  startTunnel();
});
function shutdown() {
  server.close();
  blueMap.stop();
  tunnel?.kill('SIGTERM');
  stopServer();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
