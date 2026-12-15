import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('辞書の版番号つき取得', () => {
  const app = fs.readFileSync(path.join(ROOT, 'app/src/App.jsx'), 'utf8');
  const cfg = fs.readFileSync(path.join(ROOT, 'vite.config.mjs'), 'utf8');

  it('辞書.md は中身の版番号（?v=）つきURLで取りに行く', () => {
    expect(app).toContain('./dictionary/${f.name}?v=${DICT_VERSION}');
    expect(cfg).toContain('__DICT_VERSION__');
  });

  it('条件付きGETにつながる no-cache を辞書取得に使わない', () => {
    expect(app).not.toMatch(/dictionary[^\n]*cache:\s*'no-cache'/);
  });
});
