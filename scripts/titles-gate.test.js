// Run: node --test scripts/*.test.js
// titles-gate.sh against a fake `gh` on PATH: every gh failure must fail the gate, never read as "no earlier release".
const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const GATE = path.join(__dirname, 'titles-gate.sh');
const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1 $2" in
  "release list") [ -n "\${FAIL_LIST:-}" ] && { echo "HTTP 502" >&2; exit 1; }; echo "\${FAKE_COUNT:-0}" ;;
  "release view")
    [ -n "\${FAIL_VIEW:-}" ] && { echo "HTTP 502" >&2; exit 1; }
    case "$*" in *assets*) printf '%s\\n' \${FAKE_ASSETS:-} ;; *body*) printf '%s\\n' "\${FAKE_BODY:-}" ;; esac ;;
  "release download")
    [ -n "\${FAIL_DOWNLOAD:-}" ] && { echo "HTTP 502" >&2; exit 1; }
    out=""; while [ $# -gt 0 ]; do [ "$1" = "--output" ] && out="$2"; shift; done; echo '{"prev":true}' > "$out" ;;
  *) echo "unexpected gh $*" >&2; exit 3 ;;
esac
`;

function run(args, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
  const log = path.join(dir, 'gh.log');
  const r = spawnSync('bash', [GATE, ...args.map((a) => a.replace('$DIR', dir))], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FAKE_LOG: log, ...env },
  });
  return { ...r, dir, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
}

test('prev-manifest: a failing release list fails the gate', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v1.json', '$DIR/prev.json'], { FAIL_LIST: '1' });
  assert.notStrictEqual(r.status, 0);
  assert.ok(!fs.existsSync(path.join(r.dir, 'prev.json')));
});
test('prev-manifest: a failing release view fails the gate', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v1.json', '$DIR/prev.json'], { FAKE_COUNT: '2', FAIL_VIEW: '1' });
  assert.notStrictEqual(r.status, 0);
});
test('prev-manifest: a failing download fails the gate', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v1.json', '$DIR/prev.json'], { FAKE_COUNT: '2', FAKE_ASSETS: 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz', FAIL_DOWNLOAD: '1' });
  assert.notStrictEqual(r.status, 0);
});
test('prev-manifest: no earlier titles release passes with no file', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v1.json', '$DIR/prev.json'], { FAKE_COUNT: '0' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(r.dir, 'prev.json')));
});
test('prev-manifest: the latest release with this manifest is downloaded', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v1.json', '$DIR/prev.json'], { FAKE_COUNT: '2', FAKE_ASSETS: 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(r.dir, 'prev.json'), 'utf8')), { prev: true });
});
test('prev-manifest: a latest release of another version passes with no file', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v2.json', '$DIR/prev.json'], { FAKE_COUNT: '2', FAKE_ASSETS: 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(r.dir, 'prev.json')));
});

const KEY = 'build-key: app1 movies1 series1';
test('same-build: the latest release built from the same key says same', () => {
  const r = run(['same-build', KEY], { FAKE_COUNT: '1', FAKE_BODY: `Prebuilt titles.\n${KEY}` });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.trim(), 'same');
});
test('same-build: another key says new', () => {
  const r = run(['same-build', KEY], { FAKE_COUNT: '1', FAKE_BODY: 'build-key: app1 movies2 series1' });
  assert.strictEqual(r.stdout.trim(), 'new');
});
test('same-build: a key that is only a prefix of a line says new', () => {
  const r = run(['same-build', 'build-key: app1 movies1'], { FAKE_COUNT: '1', FAKE_BODY: KEY });
  assert.strictEqual(r.stdout.trim(), 'new');
});
test('same-build: no earlier titles release says new', () => {
  const r = run(['same-build', KEY], { FAKE_COUNT: '0' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.trim(), 'new');
});
test('same-build: a gh failure fails the gate', () => {
  assert.notStrictEqual(run(['same-build', KEY], { FAIL_LIST: '1' }).status, 0);
  assert.notStrictEqual(run(['same-build', KEY], { FAKE_COUNT: '1', FAIL_VIEW: '1' }).status, 0);
});
test('an unknown command fails', () => {
  assert.notStrictEqual(run(['nope']).status, 0);
});
