#!/usr/bin/env node
/* Zero-dependency syntax check over pure-JS dirs (*.js, excluding JSX in app/ & frontend/components/). */
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIRS = ['backend', 'shared', 'frontend/data', 'frontend/utils', 'app/api'];

function collectJs(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) collectJs(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const files = DIRS.flatMap((d) => {
  try {
    return collectJs(d);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
});

for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
}

console.log(`✓ check-syntax OK — ${files.length} file .js terverifikasi`);
