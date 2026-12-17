'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const [sourceWorld, configPath, pumpkinBinary, outputRoot, worldName, sourceStamp] = process.argv.slice(2);
if (!sourceWorld || !configPath || !pumpkinBinary || !outputRoot || !/^[a-zA-Z0-9_-]{1,32}$/.test(worldName || '')) process.exit(2);

try {
  fs.mkdirSync(outputRoot, { recursive: true });
  const targetWorld = path.join(outputRoot, worldName);
  fs.cpSync(sourceWorld, targetWorld, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
  fs.copyFileSync(configPath, path.join(outputRoot, 'pumpkin.toml'));
  execFileSync(pumpkinBinary, ['--convert-world', 'anvil'], {
    cwd: outputRoot, stdio: 'ignore', timeout: 120000, maxBuffer: 1024 * 1024,
  });
  fs.writeFileSync(path.join(outputRoot, 'READY.json'), JSON.stringify({ worldName, sourceStamp, createdAt: Date.now() }));
} catch (error) {
  try { fs.writeFileSync(path.join(outputRoot, 'FAILED.txt'), String(error.stack || error)); } catch {}
  process.exit(1);
}
