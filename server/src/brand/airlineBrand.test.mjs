// Tests for the shared airline brand. Labs copy this file unchanged next to airlineBrand.js and brand.sha256; it runs
// under node --test (server) and Vitest (web) alike, and fails if any of the three copied files was edited.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { AIRLINE, airlineEmail, flightNumber, RETIRED_AIRLINE_NAMES, findRetiredNames } from './airlineBrand.js';

const { test } = process.env.VITEST ? await import('vitest') : await import('node:test');

test('the airline is PingAir Airlines, short name PingAir, vertical airlines', () => {
  assert.deepEqual({ ...AIRLINE }, {
    vertical: 'airlines', name: 'PingAir Airlines', shortName: 'PingAir', host: 'pingair',
    emailDomain: 'pingair.example', flightPrefix: 'PGA', loyaltyProgram: 'PingAir Miles',
  });
});

test('the brand cannot be changed at run time', () => {
  assert.ok(Object.isFrozen(AIRLINE) && Object.isFrozen(RETIRED_AIRLINE_NAMES));
  assert.throws(() => { 'use strict'; AIRLINE.name = 'Other'; });
});

test('emails use the .example domain and refuse bad local parts', () => {
  assert.equal(airlineEmail('emma.hartley'), 'emma.hartley@pingair.example');
  assert.equal(airlineEmail('ops_bot-2'), 'ops_bot-2@pingair.example');
  for (const bad of ['', '.', '..', '.emma', 'emma.', 'a..b', 'a@b', 'x y', 'a'.repeat(65), null, 7]) {
    assert.throws(() => airlineEmail(bad), TypeError, String(bad));
  }
});

test('flight numbers carry the prefix and refuse out-of-range numbers', () => {
  assert.equal(flightNumber(101), 'PGA101');
  for (const bad of [0, -1, 10000, 1.5, '101']) assert.throws(() => flightNumber(bad), TypeError);
});

test('no retired name matches the current brand', () => {
  assert.deepEqual(findRetiredNames(Object.values(AIRLINE).join(' | ')), []);
  assert.deepEqual(findRetiredNames(`Welcome to ${AIRLINE.name}. Your ${AIRLINE.loyaltyProgram} account. ${airlineEmail('emma.hartley')}`), []);
});

test('findRetiredNames finds old brand text and hosts, longest name first, each once', () => {
  assert.deepEqual(findRetiredNames('AirGuard Airlines and the AirGuard agent'), ['AirGuard Airlines', 'AirGuard']);
  assert.deepEqual(findRetiredNames('mail emma@airguard.example, SkyMiles, AeroGuard Air, AeroGuard Air'),
    ['airguard.example', 'SkyMiles', 'AeroGuard Air']);
  assert.deepEqual(findRetiredNames('https://mcp.larkspur-air.example/x'), ['larkspur-air.example']);
});

test('findRetiredNames ignores lowercase repo, folder and proxy-path names, and look-alike words', () => {
  const kept = 'airguard-LAB at https://local.ping-devops.com:8443/airguard/ and aeroguard-agent-governance-LAB; AirGuardian; MyAirGuard';
  assert.deepEqual(findRetiredNames(kept), []);
  assert.throws(() => findRetiredNames(null), TypeError);
});

test('brand.sha256 pins the three copied files (a hand edit fails here)', () => {
  // a path, not new URL(): under Vitest's jsdom environment the global URL is jsdom's, which fs does not accept
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const read = (f) => fs.readFileSync(path.join(dir, f));
  const lines = read('brand.sha256').toString('utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  const pinned = Object.fromEntries(lines.map((l) => l.split(/\s+/).reverse()));
  assert.deepEqual(Object.keys(pinned).sort(), ['airlineBrand.js', 'airlineBrand.test.mjs']);
  for (const [f, h] of Object.entries(pinned)) assert.equal(createHash('sha256').update(read(f)).digest('hex'), h, f);
});
