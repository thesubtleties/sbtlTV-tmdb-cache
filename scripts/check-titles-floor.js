// Refuses to publish a prebuilt titles file with far fewer rows than the newest release of its version (an export that
// shrank: a truncated TMDB download, a broken enrich), which every TV would otherwise install.
// usage: node scripts/check-titles-floor.js <new manifest.json> [<previous manifest.json>]
const fs = require('fs');

const FLOOR = 0.95;

function checkFloor(next, prev) {
  if (!prev || prev.normVersion !== next.normVersion) return null;
  for (const kind of ['movie', 'series']) {
    if (next.rows[kind] < prev.rows[kind] * FLOOR) return `${kind} rows ${next.rows[kind]} < ${FLOOR * 100}% of ${prev.rows[kind]}`;
  }
  return null;
}

if (require.main === module) {
  const [nextPath, prevPath] = process.argv.slice(2);
  const next = JSON.parse(fs.readFileSync(nextPath, 'utf8'));
  const prev = prevPath && fs.existsSync(prevPath) ? JSON.parse(fs.readFileSync(prevPath, 'utf8')) : null;
  const why = checkFloor(next, prev);
  if (why) { console.error(`Not publishing: ${why}`); process.exit(1); }
  console.log(prev ? `Rows OK against ${prev.tag}` : 'No previous release of this version to compare with');
}

module.exports = { checkFloor };
