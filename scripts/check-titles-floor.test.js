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
