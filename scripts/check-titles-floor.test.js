// Run: node --test scripts/*.test.js
const { test } = require('node:test');
const assert = require('node:assert');
const { checkFloor } = require('./check-titles-floor.js');

const m = (movie, series, normVersion = 1) => ({ normVersion, rows: { movie, series } });

test('no previous release passes', () => assert.strictEqual(checkFloor(m(10, 10), null), null));
test('same or more rows pass', () => assert.strictEqual(checkFloor(m(100, 50), m(100, 50)), null));
test('a 4% drop passes', () => assert.strictEqual(checkFloor(m(96, 50), m(100, 50)), null));
test('a movie drop below 95% fails', () => assert.match(checkFloor(m(94, 50), m(100, 50)), /movie rows 94 < 95% of 100/));
test('a series drop below 95% fails', () => assert.match(checkFloor(m(100, 10), m(100, 50)), /series/));
test('another normalisation version is not compared', () => assert.strictEqual(checkFloor(m(1, 1, 2), m(100, 50, 1)), null));

// The CLI is what the workflow runs: its exit code is the gate.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
function cli(next, prev) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floor-'));
  try {
    const n = path.join(dir, 'next.json'); fs.writeFileSync(n, JSON.stringify(next));
    const p = path.join(dir, 'prev.json'); if (prev) fs.writeFileSync(p, JSON.stringify(prev));
    return spawnSync(process.execPath, [path.join(__dirname, 'check-titles-floor.js'), n, p], { encoding: 'utf8' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('CLI: a drop below the floor exits 1 and says why', () => {
  const r = cli(m(94, 50), { ...m(100, 50), tag: 'titles-a' });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /Not publishing: movie rows 94 < 95% of 100/);
});
test('CLI: exactly 95% passes', () => assert.strictEqual(cli(m(95, 50), m(100, 50)).status, 0));
test('CLI: no previous manifest file passes', () => assert.strictEqual(cli(m(1, 1), null).status, 0));
test('CLI: rows OK against the previous release exits 0', () => {
  const r = cli(m(100, 50), { ...m(100, 50), tag: 'titles-a' });
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /Rows OK against titles-a/);
});
