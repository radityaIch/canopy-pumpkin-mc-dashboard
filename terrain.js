'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const cache = new Map();
const regionCache = new Map();
const DIMENSIONS = new Set(['overworld', 'the_nether', 'the_end']);
const MAX_CHUNK = 4 * 1024 * 1024;
const U64 = (1n << 64n) - 1n;
const P1 = 11400714785074694791n, P2 = 14029467366897019727n,
  P3 = 1609587929392839161n, P4 = 9650029242287828579n, P5 = 2870177450012600261n;

function rotl(x, n) { return ((x << BigInt(n)) | (x >> BigInt(64 - n))) & U64; }
function round(acc, input) { acc = (acc + input * P2) & U64; return (rotl(acc, 31) * P1) & U64; }
function mergeRound(acc, value) { return ((acc ^ round(0n, value)) * P1 + P4) & U64; }
function xxh64(buf) {
  let i = 0, hash;
  if (buf.length >= 32) {
    let v1 = (P1 + P2) & U64, v2 = P2, v3 = 0n, v4 = (-P1) & U64;
    const limit = buf.length - 32;
    do {
      v1 = round(v1, buf.readBigUInt64LE(i)); i += 8; v2 = round(v2, buf.readBigUInt64LE(i)); i += 8;
      v3 = round(v3, buf.readBigUInt64LE(i)); i += 8; v4 = round(v4, buf.readBigUInt64LE(i)); i += 8;
    } while (i <= limit);
    hash = (rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18)) & U64;
    hash = mergeRound(hash, v1); hash = mergeRound(hash, v2); hash = mergeRound(hash, v3); hash = mergeRound(hash, v4);
  } else hash = P5;
  hash = (hash + BigInt(buf.length)) & U64;
  while (i + 8 <= buf.length) { hash ^= round(0n, buf.readBigUInt64LE(i)); hash = (rotl(hash, 27) * P1 + P4) & U64; i += 8; }
  if (i + 4 <= buf.length) { hash ^= BigInt(buf.readUInt32LE(i)) * P1; hash = (rotl(hash, 23) * P2 + P3) & U64; i += 4; }
  while (i < buf.length) { hash ^= BigInt(buf[i++]) * P5; hash = (rotl(hash, 11) * P1) & U64; }
  hash ^= hash >> 33n; hash = (hash * P2) & U64; hash ^= hash >> 29n;
  hash = (hash * P3) & U64; hash ^= hash >> 32n;
  return hash & U64;
}

class NbtReader {
  constructor(buf) { this.b = buf; this.i = 0; }
  need(n) { if (!Number.isInteger(n) || n < 0 || n > this.b.length - this.i) throw Error('truncated NBT'); }
  string() { this.need(2); const n = this.b.readUInt16BE(this.i); this.i += 2; this.need(n); const s = this.b.toString('utf8', this.i, this.i + n); this.i += n; return s; }
  payload(type, depth = 0) {
    if (depth > 32) throw Error('NBT nesting limit');
    const b = this.b; let n, out;
    switch (type) {
      case 1: this.need(1); return b.readInt8(this.i++);
      case 2: this.need(2); out = b.readInt16BE(this.i); this.i += 2; return out;
      case 3: this.need(4); out = b.readInt32BE(this.i); this.i += 4; return out;
      case 4: this.need(8); out = b.readBigInt64BE(this.i); this.i += 8; return out;
      case 5: this.need(4); out = b.readFloatBE(this.i); this.i += 4; return out;
      case 6: this.need(8); out = b.readDoubleBE(this.i); this.i += 8; return out;
      case 7:
        this.need(4); n = b.readInt32BE(this.i); this.i += 4; if (n < 0 || n > MAX_CHUNK) throw Error('NBT array limit');
        this.need(n); out = b.subarray(this.i, this.i + n); this.i += n; return out;
      case 8: return this.string();
      case 9: {
        this.need(5); const itemType = b[this.i++]; n = b.readInt32BE(this.i); this.i += 4;
        if (n < 0 || n > 100000) throw Error('NBT list limit');
        const items = new Array(n); for (let j = 0; j < n; j++) items[j] = this.payload(itemType, depth + 1);
        return { type: itemType, items };
      }
      case 10: {
        const obj = Object.create(null); let count = 0;
        while (true) { this.need(1); const childType = b[this.i++]; if (childType === 0) return obj;
          if (++count > 100000) throw Error('NBT compound limit'); const key = this.string(); obj[key] = this.payload(childType, depth + 1); }
      }
      case 11: {
        this.need(4); n = b.readInt32BE(this.i); this.i += 4; if (n < 0 || n > MAX_CHUNK / 4) throw Error('NBT int-array limit');
        this.need(n * 4); out = new Array(n); for (let j = 0; j < n; j++) out[j] = b.readInt32BE(this.i + j * 4); this.i += n * 4; return out;
      }
      case 12: {
        this.need(4); n = b.readInt32BE(this.i); this.i += 4; if (n < 0 || n > MAX_CHUNK / 8) throw Error('NBT long-array limit');
        this.need(n * 8); out = new Array(n); for (let j = 0; j < n; j++) out[j] = b.readBigInt64BE(this.i + j * 8); this.i += n * 8; return out;
      }
      default: throw Error('unsupported NBT tag');
    }
  }
  root() { this.need(1); const type = this.b[this.i++]; if (type !== 10) throw Error('chunk NBT root is not a compound'); this.string(); return this.payload(10); }
}

function blockColor(name) {
  if (!name || /(^|:)air$/.test(name) || name.endsWith(':cave_air') || name.endsWith(':void_air')) return null;
  if (name.includes('water')) return '#397fc1'; if (name.includes('lava')) return '#e57d26';
  if (name.includes('snow') || name.includes('quartz')) return '#e9eeee'; if (name.includes('ice')) return '#90bfd9';
  if (name.includes('leaves') || name.includes('moss')) return '#477f43'; if (name.includes('grass') || name.includes('fern')) return '#79a956';
  if (name.includes('sand') || name.includes('end_stone')) return '#d9cc97'; if (name.includes('dirt') || name.includes('mud') || name.includes('farmland')) return '#937650';
  if (name.includes('log') || name.includes('wood') || name.includes('planks')) return '#a8875c'; if (name.includes('netherrack') || name.includes('nether_wart')) return '#98534b';
  if (name.includes('soul')) return '#665447'; if (name.includes('deepslate') || name.includes('basalt') || name.includes('blackstone')) return '#53535c';
  if (name.includes('stone') || name.includes('gravel') || name.includes('ore')) return '#92958e'; if (name.includes('obsidian')) return '#443956';
  return '#a39b89';
}
function shadeColor(color, factor) {
  const rgb = color.slice(1).match(/.{2}/g).map(value => Math.min(255, Math.max(0, Math.round(parseInt(value, 16) * factor))));
  return `#${rgb.map(value => value.toString(16).padStart(2, '0')).join('')}`;
}
function readChunkPixels(nbt) {
  const root = new NbtReader(nbt).root(); const data = root.Level || root;
  const sections = data.sections || data.Sections;
  if (!sections || !Array.isArray(sections.items)) throw Error('chunk has no sections');
  const pixels = new Array(256).fill(null), heights = new Array(256).fill(-Infinity);
  for (const section of sections.items) {
    if (!section || typeof section !== 'object') continue;
    const y = Number(section.Y); const states = section.block_states || section;
    const paletteTag = states.palette || states.Palette;
    if (!paletteTag || !Array.isArray(paletteTag.items) || paletteTag.items.length < 1 || paletteTag.items.length > 4096) continue;
    const palette = paletteTag.items.map(entry => blockColor(entry?.Name || entry?.name));
    const longs = states.data || states.BlockStates || [];
    const count = palette.length; let bits = 4; while (2 ** bits < count) bits++;
    const perLong = Math.floor(64 / bits); const padded = Array.isArray(longs) && longs.length === Math.ceil(4096 / perLong);
    if (count > 1 && (!Array.isArray(longs) || (!padded && longs.length !== Math.ceil((4096 * bits) / 64)))) continue;
    for (let ly = 15; ly >= 0; ly--) {
      const height = y * 16 + ly;
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        const col = z * 16 + x; if (height <= heights[col]) continue;
        const index = ly * 256 + col; let paletteIndex = 0;
        if (count > 1) {
          const word = padded ? Math.floor(index / perLong) : Math.floor((index * bits) / 64);
          const shift = padded ? (index % perLong) * bits : (index * bits) % 64;
          let value = BigInt.asUintN(64, BigInt(longs[word]));
          let packed = value >> BigInt(shift);
          if (!padded && shift + bits > 64) packed |= BigInt.asUintN(64, BigInt(longs[word + 1] || 0)) << BigInt(64 - shift);
          paletteIndex = Number(packed & BigInt((1 << bits) - 1));
        }
        const color = palette[paletteIndex]; if (color) { pixels[col] = color; heights[col] = height; }
      }
    }
  }
  return { pixels, heights };
}
function lz4Block(input, outputLength) {
  const output = Buffer.alloc(outputLength); let si = 0, oi = 0;
  while (si < input.length) {
    const token = input[si++]; let literals = token >> 4;
    if (literals === 15) { let more; do { if (si >= input.length) throw Error('bad LZ4 literal length'); more = input[si++]; literals += more; } while (more === 255); }
    if (literals > input.length - si || literals > output.length - oi) throw Error('bad LZ4 literal run');
    input.copy(output, oi, si, si + literals); si += literals; oi += literals;
    if (si === input.length) { if (oi !== output.length) throw Error('short LZ4 output'); return output; }
    if (input.length - si < 2) throw Error('short LZ4 offset');
    const distance = input.readUInt16LE(si); si += 2;
    if (!distance || distance > oi) throw Error('invalid LZ4 offset');
    let match = (token & 15) + 4;
    if ((token & 15) === 15) { let more; do { if (si >= input.length) throw Error('bad LZ4 match length'); more = input[si++]; match += more; } while (more === 255); }
    if (match > output.length - oi) throw Error('oversized LZ4 match');
    for (let j = 0; j < match; j++) { output[oi] = output[oi - distance]; oi++; }
  }
  if (oi !== output.length) throw Error('short LZ4 output');
  return output;
}
function lz4Stream(data) {
  let offset = 0; const blocks = []; let total = 0;
  while (data.length - offset >= 21) {
    const h = data.subarray(offset, offset + 21); offset += 21;
    if (h.toString('ascii', 0, 8) !== 'LZ4Block') throw Error('bad LZ4 header');
    const kind = h[8] & 0xf0, packed = h.readUInt32LE(9), length = h.readUInt32LE(13);
    if (length === 0 && packed === 0 && offset === data.length && (kind === 0x10 || kind === 0x20)) break;
    if (!length || !packed || packed > data.length - offset || length > MAX_CHUNK - total) throw Error('invalid LZ4 frame');
    const payload = data.subarray(offset, offset + packed); offset += packed;
    const block = kind === 0x10 && packed === length ? Buffer.from(payload) : kind === 0x20 ? lz4Block(payload, length) : null;
    if (!block) throw Error('unsupported LZ4 block');
    blocks.push(block); total += block.length;
    if (offset === data.length) break;
  }
  if (!total || offset !== data.length) throw Error('incomplete LZ4 stream');
  return Buffer.concat(blocks, total);
}

function getRegion(root, dimension, cx, cz) {
  if (!DIMENSIONS.has(dimension)) throw Error('Invalid dimension');
  const rx = Math.floor(cx / 32), rz = Math.floor(cz / 32);
  const region = path.join(root, 'dimensions', 'minecraft', dimension, 'region', `r.${rx}.${rz}.pump`);
  let stat; try { stat = fs.statSync(region); } catch { return null; }
  if (!stat.isFile() || stat.size < 8448 || stat.size > 256 * 1024 * 1024) return null;
  const id = `${region}:${stat.size}:${stat.mtimeMs}`;
  let cached = regionCache.get(id);
  if (cached) return { region, rx, rz, stat, cached };
  const fd = fs.openSync(region, 'r'); const header = Buffer.alloc(8448);
  try { if (fs.readSync(fd, header, 0, header.length, 0) !== header.length) return null; } finally { fs.closeSync(fd); }
  if (header.toString('binary', 0, 8) !== 'PUMP\0\0\0\x01' || header.readInt32BE(8) !== rx || header.readInt32BE(12) !== rz) return null;
  cached = { header }; regionCache.set(id, cached);
  while (regionCache.size > 64) regionCache.delete(regionCache.keys().next().value);
  return { region, rx, rz, stat, cached };
}
function getPixels(root, dimension, cx, cz) {
  const info = getRegion(root, dimension, cx, cz); if (!info) return getAnvilPixels(root, dimension, cx, cz);
  const localX = cx - info.rx * 32, localZ = cz - info.rz * 32, index = localZ * 32 + localX;
  const headerOffset = 256 + index * 8, sector = info.cached.header.readUInt32BE(headerOffset), length = info.cached.header.readUInt32BE(headerOffset + 4);
  if (sector < 33 || length < 13 || length > 64 * 1024 * 1024 || sector * 256 + length > info.stat.size) return getAnvilPixels(root, dimension, cx, cz);
  const key = `${info.region}:${index}:${info.stat.mtimeMs}`;
  if (cache.has(key)) return cache.get(key);
  const fd = fs.openSync(info.region, 'r'), record = Buffer.alloc(length);
  try { if (fs.readSync(fd, record, 0, length, sector * 256) !== length) return null; } finally { fs.closeSync(fd); }
  const expectedSize = record.readUInt32BE(0), expectedHash = record.readBigUInt64BE(4);
  if (expectedSize < 1 || expectedSize > MAX_CHUNK) return null;
  let nbt;
  try { nbt = zlib.zstdDecompressSync(record.subarray(12), { maxOutputLength: MAX_CHUNK }); } catch { return null; }
  if (nbt.length !== expectedSize || xxh64(nbt) !== expectedHash) return null;
  let pixels; try { pixels = readChunkPixels(nbt); } catch { return null; }
  cache.set(key, pixels); while (cache.size > 2048) cache.delete(cache.keys().next().value);
  return pixels;
}

function getAnvilPixels(root, dimension, cx, cz) {
  if (!DIMENSIONS.has(dimension)) throw Error('Invalid dimension');
  const rx = Math.floor(cx / 32), rz = Math.floor(cz / 32);
  const file = path.join(root, 'dimensions', 'minecraft', dimension, 'region', `r.${rx}.${rz}.mca`);
  let stat; try { stat = fs.statSync(file); } catch { return null; }
  if (!stat.isFile() || stat.size < 8192 || stat.size > 256 * 1024 * 1024) return null;
  const localX = cx - rx * 32, localZ = cz - rz * 32, slot = localZ * 32 + localX;
  const header = Buffer.alloc(4); const fd = fs.openSync(file, 'r');
  try { if (fs.readSync(fd, header, 0, 4, slot * 4) !== 4) return null; } finally { fs.closeSync(fd); }
  const location = header.readUIntBE(0, 3), sectors = header[3];
  if (location < 2 || sectors === 0 || (location + sectors) * 4096 > stat.size) return null;
  const key = `${file}:${slot}:${stat.mtimeMs}`; if (cache.has(key)) return cache.get(key);
  const record = Buffer.alloc(sectors * 4096), regionFd = fs.openSync(file, 'r');
  try { if (fs.readSync(regionFd, record, 0, record.length, location * 4096) < 5) return null; } finally { fs.closeSync(regionFd); }
  const length = record.readUInt32BE(0), compression = record[4] & 0x7f;
  if (length < 2 || length + 4 > record.length || (record[4] & 0x80) !== 0) return null;
  let nbt;
  try {
    const compressed = record.subarray(5, 4 + length);
    nbt = compression === 1 ? zlib.gunzipSync(compressed, { maxOutputLength: MAX_CHUNK })
      : compression === 2 ? zlib.inflateSync(compressed, { maxOutputLength: MAX_CHUNK })
        : compression === 3 ? compressed : compression === 4 ? lz4Stream(compressed) : null;
  } catch { return null; }
  if (!nbt || nbt.length > MAX_CHUNK) return null;
  let pixels; try { pixels = readChunkPixels(nbt); } catch { return null; }
  cache.set(key, pixels); while (cache.size > 2048) cache.delete(cache.keys().next().value);
  return pixels;
}
function svgMap(root, dimension, blockX, blockZ) {
  const width = 1000, height = 420, scale = 2;
  const centerX = Math.floor(blockX / 16), centerZ = Math.floor(blockZ / 16);
  const localX = blockX - centerX * 16, localZ = blockZ - centerZ * 16;
  const chunkRangeX = Math.ceil(width / (16 * scale) / 2) + 1;
  const chunkRangeZ = Math.ceil(height / (16 * scale) / 2) + 1;
  const chunks = [];
  for (let cz = centerZ - chunkRangeZ; cz <= centerZ + chunkRangeZ; cz++) {
    for (let cx = centerX - chunkRangeX; cx <= centerX + chunkRangeX; cx++) {
      const pixels = getPixels(root, dimension, cx, cz); if (pixels && pixels.pixels.some(Boolean)) chunks.push({ cx, cz, ...pixels });
    }
  }
  const pieces = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><rect width="100%" height="100%" fill="#18251f"/>`];
  for (const chunk of chunks) {
    const ox = width / 2 + ((chunk.cx - centerX) * 16 - localX) * scale;
    const oy = height / 2 + ((chunk.cz - centerZ) * 16 - localZ) * scale;
    for (let z = 0; z < 16; z++) {
      let x = 0;
      while (x < 16) {
        const i = z * 16 + x, color = chunk.pixels[i]; if (!color) { x++; continue; }
        let shade = 1;
        if (z > 0 && chunk.pixels[i - 16]) shade = chunk.heights[i] > chunk.heights[i - 16] ? 1.08 : chunk.heights[i] < chunk.heights[i - 16] ? .86 : 1;
        let end = x + 1;
        while (end < 16 && chunk.pixels[z * 16 + end] === color && (z === 0 || (chunk.heights[z * 16 + end] > chunk.heights[(z - 1) * 16 + end] ? 1.08 : chunk.heights[z * 16 + end] < chunk.heights[(z - 1) * 16 + end] ? .86 : 1) === shade)) end++;
        const fill = shade === 1 ? color : shadeColor(color, shade);
        pieces.push(`<rect x="${ox + x * scale}" y="${oy + z * scale}" width="${(end - x) * scale}" height="${scale}" fill="${fill}"/>`); x = end;
      }
    }
  }
  pieces.push('</svg>');
  return pieces.join('');
}

module.exports = { svgMap };
