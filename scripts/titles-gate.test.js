// Run: node --test scripts/*.test.js
// titles-gate.sh against a fake `gh` on PATH: every gh failure must fail the gate, never read as "no earlier release".
const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const GATE = path.join(__dirname, 'titles-gate.sh');
// `release list` prints FAKE_NEWEST (what the gate's --jq yields: the newest titles-* tag, or nothing).
const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1 $2" in
  "release list") [ -n "\${FAIL_LIST:-}" ] && { echo "HTTP 502" >&2; exit 1; }; echo "\${FAKE_NEWEST:-}" ;;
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
  try {
    fs.writeFileSync(path.join(dir, 'gh'), FAKE_GH, { mode: 0o755 });
    const log = path.join(dir, 'gh.log');
    const out = path.join(dir, 'prev.json');
    const r = spawnSync('bash', [GATE, ...args.map((a) => a.replace('$OUT', out))], {
      encoding: 'utf8',
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FAKE_LOG: log, ...env },
    });
    return {
      ...r,
      wrote: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null,
      calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [],
    };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const PREV = ['prev-manifest', 'tmdb-titles-v1.json', '$OUT'];
const NEWEST = 'titles-2026-11-28-1600';
const BOTH = 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz';

test('prev-manifest: a failing release list fails the gate', () => {
  const r = run(PREV, { FAIL_LIST: '1' });
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.wrote, null);
});
test('prev-manifest: a failing release view fails the gate', () => {
  assert.strictEqual(run(PREV, { FAKE_NEWEST: NEWEST, FAIL_VIEW: '1' }).status, 1);
});
test('prev-manifest: a failing download fails the gate', () => {
  assert.strictEqual(run(PREV, { FAKE_NEWEST: NEWEST, FAKE_ASSETS: BOTH, FAIL_DOWNLOAD: '1' }).status, 1);
});
test('prev-manifest: no earlier titles release passes with no file', () => {
  const r = run(PREV, { FAKE_NEWEST: '' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.wrote, null);
});
test('prev-manifest: the newest titles release is read by its tag (never GitHub\'s "latest" mark)', () => {
  const r = run(PREV, { FAKE_NEWEST: NEWEST, FAKE_ASSETS: BOTH });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.wrote, { prev: true });
  assert.ok(r.calls.some((c) => c.startsWith(`release view ${NEWEST} `)), r.calls.join('\n'));
  assert.ok(r.calls.some((c) => c.startsWith(`release download ${NEWEST} `)), r.calls.join('\n'));
});
test('prev-manifest: a newest release of another version passes with no file', () => {
  const r = run(['prev-manifest', 'tmdb-titles-v2.json', '$OUT'], { FAKE_NEWEST: NEWEST, FAKE_ASSETS: BOTH });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.wrote, null);
});
test('prev-manifest: an asset name that only contains the manifest name is not taken for it', () => {
  const r = run(PREV, { FAKE_NEWEST: NEWEST, FAKE_ASSETS: 'old-tmdb-titles-v1.json' });
  assert.strictEqual(r.wrote, null);
});

const KEY = 'build-key: app1 movies1 series1';
test('same-build: the newest release built from the same key says same', () => {
  const r = run(['same-build', KEY], { FAKE_NEWEST: NEWEST, FAKE_BODY: `Prebuilt titles.\n${KEY}` });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.trim(), 'same');
  assert.ok(r.calls.some((c) => c.startsWith(`release view ${NEWEST} `)));
});
test('same-build: another key says new', () => {
  assert.strictEqual(run(['same-build', KEY], { FAKE_NEWEST: NEWEST, FAKE_BODY: 'build-key: app1 movies2 series1' }).stdout.trim(), 'new');
});
test('same-build: a key that is only a prefix of a line says new', () => {
  assert.strictEqual(run(['same-build', 'build-key: app1 movies1'], { FAKE_NEWEST: NEWEST, FAKE_BODY: KEY }).stdout.trim(), 'new');
});
test('same-build: no earlier titles release says new', () => {
  const r = run(['same-build', KEY], { FAKE_NEWEST: '' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout.trim(), 'new');
});
test('same-build: a gh failure fails the gate', () => {
  assert.strictEqual(run(['same-build', KEY], { FAIL_LIST: '1' }).status, 1);
  assert.strictEqual(run(['same-build', KEY], { FAKE_NEWEST: NEWEST, FAIL_VIEW: '1' }).status, 1);
});

const C1 = 'a'.repeat(40); const C2 = 'b'.repeat(40); const C3 = 'c'.repeat(40);
test('app-refs: one pinned commit gives a one-item list', () => {
  const r = run(['app-refs', C1]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(JSON.parse(r.stdout), [C1]);
  assert.deepStrictEqual(r.calls, []);
});
test('app-refs: stable and dev commits, space or comma separated, keep their order', () => {
  assert.deepStrictEqual(JSON.parse(run(['app-refs', `${C1} ${C2}`]).stdout), [C1, C2]);
  assert.deepStrictEqual(JSON.parse(run(['app-refs', ` ${C1},${C2} , ${C3} `]).stdout), [C1, C2, C3]);
});
for (const [why, refs] of [['empty', ''], ['only separators', ' , '], ['a branch', 'main'], ['dev beside a commit', `${C1} dev`], ['a short id', 'abc1234'],
  ['uppercase hex', 'A'.repeat(40)], ['41 characters', 'a'.repeat(41)], ['a tag', 'v0.18.0'], ['an id with a newline', `${C1}\nbuild-key: x`],
  ['the same commit twice', `${C1} ${C1}`], ['four commits', `${C1} ${C2} ${C3} ${'d'.repeat(40)}`]]) {
  test(`app-refs: ${why} is refused`, () => {
    const r = run(['app-refs', refs]);
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /APP_REF/);
    assert.strictEqual(r.stdout, '');
  });
}

test('same-build: every key present in the newest release says same', () => {
  const r = run(['same-build', 'build-key: a m s', 'build-key: b m s'], { FAKE_NEWEST: NEWEST, FAKE_BODY: 'notes\nbuild-key: b m s\nbuild-key: a m s' });
  assert.strictEqual(r.stdout.trim(), 'same');
});
test('same-build: one key missing (a pin moved or was added) says new', () => {
  const r = run(['same-build', 'build-key: a m s', 'build-key: c m s'], { FAKE_NEWEST: NEWEST, FAKE_BODY: 'build-key: a m s\nbuild-key: b m s' });
  assert.strictEqual(r.stdout.trim(), 'new');
});
test('same-build: fewer pins than the newest release (one dropped) says new', () => {
  const r = run(['same-build', 'build-key: a m s'], { FAKE_NEWEST: NEWEST, FAKE_BODY: 'build-key: a m s\nbuild-key: b m s' });
  assert.strictEqual(r.stdout.trim(), 'new');
});

function manifests(list) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-'));
  return { dir, files: list.map((v, i) => { const f = path.join(dir, `m${i}.json`); fs.writeFileSync(f, JSON.stringify({ normVersion: v })); return f; }) };
}
test('distinct-versions: one manifest per normalisation version passes', () => {
  const { dir, files } = manifests([1, 2]);
  try { assert.strictEqual(run(['distinct-versions', ...files]).status, 0); } finally { fs.rmSync(dir, { recursive: true }); }
});
test('distinct-versions: two builds of the same version are refused', () => {
  const { dir, files } = manifests([1, 1]);
  try {
    const r = run(['distinct-versions', ...files]);
    assert.strictEqual(r.status, 1);
    assert.match(r.stderr, /more than one build of normalisation version 1/);
  } finally { fs.rmSync(dir, { recursive: true }); }
});
test('distinct-versions: no manifests is refused', () => {
  assert.strictEqual(run(['distinct-versions']).status, 1);
});
test('newest-release lookups leave drafts out (an upload that failed part-way is not "newest")', () => {
  const r = run(['same-build', 'build-key: a m s'], { FAKE_NEWEST: '' });
  assert.ok(r.calls.some((c) => c.startsWith('release list ') && c.includes('--exclude-drafts')), r.calls.join('\n'));
});

// built-set: what publish downloaded must be exactly one folder per planned commit, each from this run's tag.
function builtTree(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'built-'));
  for (const [folder, tag, n = 1] of entries) {
    fs.mkdirSync(path.join(dir, folder));
    for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, folder, `tmdb-titles-v${i + 1}.json`), JSON.stringify({ tag }));
  }
  return dir;
}
const T = 'titles-2026-11-29-1600';
for (const [why, entries, refs, ok] of [
  ['one folder per pin, all from this tag', [[`titles-${C1}`, T], [`titles-${C2}`, T]], [C1, C2], true],
  ['a single pin', [[`titles-${C1}`, T]], [C1], true],
  ['a pin with no files (an expired or missing artifact)', [[`titles-${C1}`, T]], [C1, C2], false],
  ['an extra folder (a dropped pin from an earlier attempt)', [[`titles-${C1}`, T], [`titles-${C2}`, T]], [C1], false],
  ['a manifest from another tag (an earlier run)', [[`titles-${C1}`, T], [`titles-${C2}`, 'titles-2026-11-25-1600']], [C1, C2], false],
  ['two manifests in one folder', [[`titles-${C1}`, T, 2]], [C1], false],
]) {
  test(`built-set: ${why} ${ok ? 'passes' : 'is refused'}`, () => {
    const dir = builtTree(entries);
    try {
      const r = run(['built-set', JSON.stringify(refs), T, dir]);
      assert.strictEqual(r.status, ok ? 0 : 1, r.stderr);
    } finally { fs.rmSync(dir, { recursive: true }); }
  });
}

// kept-versions: a version the newest release had is never dropped unless the run names it.
function built(versions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kv-'));
  return { dir, files: versions.map((v) => { const f = path.join(dir, `tmdb-titles-v${v}.json`); fs.writeFileSync(f, JSON.stringify({ normVersion: v })); return f; }) };
}
for (const [why, had, now, drop, ok] of [
  ['the same versions', 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz', [1], '', true],
  ['a version added (a bump in testing)', 'tmdb-titles-v1.json tmdb-titles-v1.sqlite.gz', [1, 2], '', true],
  ['a version dropped without saying so', 'tmdb-titles-v1.json tmdb-titles-v2.json', [2], '', false],
  ['a version dropped and named', 'tmdb-titles-v1.json tmdb-titles-v2.json', [2], '1', true],
  ['the wrong version named', 'tmdb-titles-v1.json tmdb-titles-v2.json', [2], '3', false],
  ['no earlier release', '', [1], '', true],
]) {
  test(`kept-versions: ${why} ${ok ? 'passes' : 'is refused'}`, () => {
    const { dir, files } = built(now);
    try {
      const r = run(['kept-versions', drop, ...files], had ? { FAKE_NEWEST: NEWEST, FAKE_ASSETS: had } : { FAKE_NEWEST: '' });
      assert.strictEqual(r.status, ok ? 0 : 1, r.stderr);
      if (!ok && why.includes('without')) assert.match(r.stderr, /would drop normalisation version 1/);
    } finally { fs.rmSync(dir, { recursive: true }); }
  });
}
test('kept-versions: a drop list that is not version numbers is refused', () => {
  const { dir, files } = built([1]);
  try { assert.strictEqual(run(['kept-versions', '1; rm -rf /', ...files], { FAKE_NEWEST: '' }).status, 1); } finally { fs.rmSync(dir, { recursive: true }); }
});
test('kept-versions: a gh failure fails the gate', () => {
  const { dir, files } = built([1]);
  try { assert.strictEqual(run(['kept-versions', '', ...files], { FAIL_LIST: '1' }).status, 1); } finally { fs.rmSync(dir, { recursive: true }); }
});

test('an unknown command fails', () => {
  assert.strictEqual(run(['nope']).status, 2);
});
test('same-build: release notes with CRLF line endings still match', () => {
  const r = run(['same-build', 'build-key: a m s'], { FAKE_NEWEST: NEWEST, FAKE_BODY: 'notes\r\n\r\nbuild-key: a m s\r' });
  assert.strictEqual(r.stdout.trim(), 'same');
});
