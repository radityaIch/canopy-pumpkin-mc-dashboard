'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const crypto = require('node:crypto');

function worldStamp(worldPath) {
  const entries = [];
  const dimensions = path.join(worldPath, 'dimensions', 'minecraft');
  for (const dimension of ['overworld', 'the_nether', 'the_end']) {
    for (const folder of ['region', 'entities']) {
      const dir = path.join(dimensions, dimension, folder);
      let files; try { files = fs.readdirSync(dir); } catch { continue; }
      for (const name of files.sort()) {
        if (!/\.pump$|\.mca$|\.linear$/.test(name)) continue;
        try { const s = fs.statSync(path.join(dir, name)); entries.push(`${dimension}/${folder}/${name}:${s.size}:${s.mtimeMs}`); } catch {}
      }
    }
  }
  return crypto.createHash('sha1').update(entries.join('\n')).digest('hex');
}
function convert() {
  const [sourceWorld, configPath, pumpkinBinary, outputRoot, worldName, sourceStamp] = process.argv.slice(2);
  if (!sourceWorld || !configPath || !pumpkinBinary || !outputRoot || !/^[a-zA-Z0-9_-]{1,32}$/.test(worldName || '')) process.exit(2);

  try {
    fs.mkdirSync(outputRoot, { recursive: true });
    const targetWorld = path.join(outputRoot, worldName);
    fs.cpSync(sourceWorld, targetWorld, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
    // Only the copy must see a stable save. Pumpkin can keep saving during conversion.
    if (worldStamp(sourceWorld) !== sourceStamp) process.exit(3);
    fs.copyFileSync(configPath, path.join(outputRoot, 'pumpkin.toml'));
    execFileSync(pumpkinBinary, ['--convert-world', 'anvil'], {
      cwd: outputRoot, stdio: 'ignore', maxBuffer: 1024 * 1024,
    });
    fs.writeFileSync(path.join(outputRoot, 'READY.json'), JSON.stringify({ worldName, sourceStamp, createdAt: Date.now() }));
  } catch (error) {
    try { fs.writeFileSync(path.join(outputRoot, 'FAILED.txt'), String(error.stack || error)); } catch {}
    process.exit(1);
  }
}

if (require.main === module) convert();
module.exports = { worldStamp };
