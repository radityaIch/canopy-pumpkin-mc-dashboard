'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { pipeline } = require('node:stream');

const base = path.join(__dirname, 'cache', 'bluemap');
const bundled = path.join(__dirname, 'bluemap');
const core = path.join(bundled, 'core.conf');
const dimensions = {
  overworld: { name: 'Overworld', order: 0 },
  the_nether: { name: 'Nether', order: 1, sky: '#290000', void: '#150000' },
  the_end: { name: 'The End', order: 2, sky: '#080010', void: '#080010' },
};
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
  '.conf': 'text/plain', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm',
};
let job;
let failure;
let retryAt = 0;
const validWorld = name => /^[a-zA-Z0-9_-]{1,32}$/.test(name);
function location(name) {
  if (!validWorld(name)) throw Error('Unsupported world name');
  return path.join(base, name);
}
function record(world) {
  try { return JSON.parse(fs.readFileSync(path.join(location(world), 'rendered.json'), 'utf8')); }
  catch { return null; }
}
function configured() {
  return Boolean(process.env.BLUEMAP_CLIENT_JAR) || /^\s*accept-download\s*[:=]\s*true\s*(?:#.*)?$/m.test(fs.readFileSync(core, 'utf8'));
}
function status(world) {
  const saved = record(world);
  const message = failure?.world === world ? failure.message : '';
  return { revision: saved?.revision ?? null, renderedAt: saved?.time ?? null,
    url: saved ? '/bluemap/' + world + '/' : null, dimensions: saved?.ids || [], rendering: job?.world === world,
    configured: configured(), error: message };
}
function templates(snapshot, working) {
  const config = path.join(working, 'config');
  const maps = path.join(config, 'maps');
  fs.mkdirSync(maps, { recursive: true });
  fs.copyFileSync(core, path.join(config, 'core.conf'));
  if (process.env.BLUEMAP_CLIENT_JAR) {
    const data = path.join(working, 'resources');
    fs.mkdirSync(data, { recursive: true });
    fs.copyFileSync(path.resolve(process.env.BLUEMAP_CLIENT_JAR), path.join(data, 'minecraft-client-26.4.jar'));
    fs.appendFileSync(path.join(config, 'core.conf'), '\ndata: "resources"\n');
  }
  // Keep BlueMap's world identifier stable across temporary snapshot directories.
  const link = path.join(working, 'saved-world');
  const temporary = link + '.' + process.pid;
  fs.rmSync(temporary, { force: true });
  fs.symlinkSync(snapshot.worldPath, temporary, 'dir');
  fs.renameSync(temporary, link);
  const ids = [];
  for (const [id, style] of Object.entries(dimensions)) {
    const dir = path.join(snapshot.worldPath, 'dimensions', 'minecraft', id, 'region');
    const file = path.join(maps, id + '.conf');
    if (!fs.existsSync(dir) || !fs.readdirSync(dir).some(name => /^r\.-?\d+\.-?\d+\.mca$/.test(name))) {
      fs.rmSync(file, { force: true });
      continue;
    }
    const fields = [
      'world: "saved-world"', 'dimension: "minecraft:' + id + '"',
      'name: ' + JSON.stringify(style.name), 'sorting: ' + style.order,
      'storage: "file"', 'ignore-missing-light-data: true', 'min-inhabited-time: 0',
    ];
    if (style.sky) fields.push('sky-color: "' + style.sky + '"', 'void-color: "' + style.void + '"',
      'ambient-light: 0.6', 'remove-caves-below-y: -10000');
    if (id === 'the_nether') fields.push('render-mask: [{}, {subtract: true, min-y: 90, max-y: 127}]');
    fs.writeFileSync(file, fields.join('\n') + '\n');
    ids.push(id);
  }
  return ids;
}
function start(snapshot, log) {
  if (!snapshot || job) return;
  const world = snapshot.worldName;
  if (record(world)?.revision === snapshot.id || (failure?.world === world && Date.now() < retryAt)) return;
  const working = location(world);
  const fail = message => {
    failure = { world, message };
    retryAt = Date.now() + 60000;
    log('BlueMap: ' + message);
  };
  try {
    const ids = templates(snapshot, working);
    if (!ids.length) return fail('No saved Anvil terrain yet. Explore the world and save it.');
    const fd = fs.openSync(path.join(working, 'render.log'), 'w');
    let proc;
    try {
      proc = spawn(process.env.BLUEMAP_JAVA || 'java', [
        '-jar', path.join(bundled, 'bluemap-5.31-cli.jar'), '-r', '-g', '-v', '26.4', '-m', ids.join(','),
      ], { cwd: working, stdio: ['ignore', fd, fd] });
    } finally { fs.closeSync(fd); }
    job = { proc, world };
    failure = null;
    let launchError;
    proc.once('error', err => { launchError = err.message; });
    proc.once('close', code => {
      job = null;
      if (code !== 0) return fail((launchError || 'Render failed (exit ' + code + '). Check Java 25+ and the asset download.') + ' See cache/bluemap/' + world + '/render.log');
      try {
        const web = path.join(working, 'web');
        for (const id of ids) {
          const dir = path.join(web, 'maps', id);
          fs.accessSync(path.join(dir, 'settings.json'));
          if (!['textures.json', 'textures.json.gz'].some(file => fs.existsSync(path.join(dir, file)))) {
            throw Error('Missing rendered textures for ' + id);
          }
        }
        fs.accessSync(path.join(web, 'index.html'));
        const file = path.join(working, 'rendered.json');
        fs.writeFileSync(file + '.tmp', JSON.stringify({ revision: snapshot.id, time: Date.now(), ids }));
        fs.renameSync(file + '.tmp', file);
        log('BlueMap updated ' + world);
      } catch (error) { fail(error.message + ' — see render.log'); }
    });
  } catch (error) { fail(error.message); }
}

function playerId(player) {
  const uuid = player.id || player.uuid;
  if (typeof uuid === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(uuid)) return uuid;
  // Older bridge builds may only supply a player name.
  const hex = crypto.createHash('md5').update('OfflinePlayer:' + player.name).digest();
  hex[6] = (hex[6] & 15) | 48;
  hex[8] = (hex[8] & 63) | 128;
  return hex.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
function playersFor(players, world, dimension) {
  return players.filter(p => p && p.world === world &&
    String(p.dimension).replace(/^minecraft:/, '') === dimension && typeof p.name === 'string' &&
    [p.x, p.y, p.z].every(Number.isFinite)).map(p => ({
      uuid: playerId(p),
      name: p.name, foreign: false, position: { x: p.x, y: p.y, z: p.z },
      rotation: { pitch: Number.isFinite(p.pitch) ? p.pitch : 0, yaw: Number.isFinite(p.yaw) ? p.yaw : 0, roll: 0 },
    }));
}
function serve(pathname, world, readLive, res) {
  const prefix = '/bluemap/' + world + '/';
  function empty(code) { res.writeHead(code, { 'Cache-Control': 'no-store' }); res.end(); }
  if (!pathname.startsWith(prefix) || !validWorld(world)) return empty(404);
  const rel = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
  if (rel.split('/').some(k => !/^[\w.-]+$/.test(k) || k.startsWith('.'))) return empty(404);
  const live = /^maps\/(overworld|the_nether|the_end)\/live\/players\.json$/.exec(rel);
  if (live) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ players: playersFor(readLive().players, world, live[1]) }));
  }
  if (rel.endsWith('/live/sse')) return empty(204); // BlueMap then polls the JSON endpoint.
  const root = path.join(location(world), 'web');
  let target = path.join(root, rel);
  let gzip = false;
  if (!fs.existsSync(target) && fs.existsSync(target + '.gz')) { target += '.gz'; gzip = true; }
  if (!fs.existsSync(target) && /^maps\/[^/]+\/assets\/playerheads\/[\da-f-]+\.png$/i.test(rel)) {
    target = path.join(root, 'assets', 'steve.png');
  }
  if (!fs.existsSync(target) && rel.endsWith('/live/markers.json')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end('{}');
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return empty(rel.includes('/tiles/') ? 204 : 404);
  const headers = { 'Content-Type': types[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  if (gzip) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  pipeline(fs.createReadStream(target), res, () => {});
}
module.exports = { start, status, serve, configured, busy: () => Boolean(job), stop: () => job?.proc.kill(), playersFor };
