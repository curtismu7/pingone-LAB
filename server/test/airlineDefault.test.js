// The default airline story uses the shared brand (fleet spec 2026-11-28). Four packs: airlines (default),
// banking, healthcare, retail. The protocol cards and the mock user alice are not part of the story and do not change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLab } from './helpers.js';
import { DEFAULTS, VERTICALS, CAST_KEYS, validateConfig } from '../src/customer.js';
import { loadStories, renderStory, verticalList, tokensIn, StoryError, WORD_KEYS } from '../src/stories.js';
import { EXPLAIN, SPEC } from '../../web/src/content.js';
import { AIRLINE, findRetiredNames } from '../src/brand/airlineBrand.js';
import { OVERRIDE_BRAND } from './brandFixtures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readRoot = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// Brand strings of the other packs (company, cast and payee names), and the names this family retired.
const OTHER_BRANDS = /fabrikam|northwind|contoso|harbor|vellum|ridgeview|copperline|ridge utilities/i;
const RETIRED = /Meridian Air|meridianair|Skyline Air|Northwind Air|Meridian Journeys|Contoso Air|Tessera Travel/i;
// Finance, health and retail wording that must not show in the airline run.
const OTHER_DOMAIN = /\bbank|payments? service|\bledger\b|\bpatient|clinic|pharmacy|\bshop|warehouse|\bstore\b/i;

const specText = () => Object.values(SPEC).flatMap((s) => [s.solves, s.example, s.agents]);

// Everything the default page says about the story: the intro, every card line, the explain paragraphs, every flow's spec note
// (SpecNote renders SPEC under every pack, so it must stay vertical-neutral), the example config.
function airlineRunText(story) {
  return [...story.intro, ...Object.values(story.cards), ...Object.values(story.cast), story.label,
    ...Object.values(EXPLAIN), ...specText(), readRoot('customer.config.example.json')].join('\n');
}

test('the default vertical is airlines; four packs, each telling every card; the three older packs are still selectable', () => {
  assert.equal(DEFAULTS.vertical, 'airlines');
  assert.equal(validateConfig({}).config.vertical, 'airlines');
  assert.deepEqual(VERTICALS, ['airlines', 'banking', 'healthcare', 'retail']);
  assert.deepEqual(verticalList().map((v) => v.id), VERTICALS);
  assert.equal(verticalList()[0].label, 'Airlines');
  const stories = loadStories();
  for (const v of VERTICALS) assert.deepEqual(Object.keys(renderStory(v).cards).sort(), [...stories.common.cards].sort(), v);
});

test('an unknown vertical falls back to airlines with a warning; a saved banking, healthcare or retail config keeps working', () => {
  for (const bad of ['nope', '__proto__', 'airline', 'Airlines', '', null, 7]) {
    const { config, warnings } = validateConfig({ vertical: bad });
    assert.equal(config.vertical, 'airlines', String(bad));
    assert.equal(renderStory(config.vertical, config).cast.company, AIRLINE.name, String(bad));
    assert.ok(warnings.some((w) => w.startsWith('vertical')), String(bad));
  }
  for (const v of ['banking', 'healthcare', 'retail']) {
    const { config, warnings } = validateConfig({ vertical: v });
    assert.equal(config.vertical, v);
    assert.deepEqual(warnings, []);
  }
  assert.throws(() => renderStory('nope'), StoryError);
});

test('undefined-token test covers the airlines pack: every token is a cast or word key, and one that is not fails loudly', () => {
  const stories = loadStories();
  const known = new Set([...CAST_KEYS, ...WORD_KEYS]);
  for (const text of [...stories.common.intro, ...Object.values(stories.packs.airlines.cards)]) for (const k of tokensIn(text)) assert.ok(known.has(k), k);
  for (const k of CAST_KEYS) assert.ok(stories.packs.airlines.cast[k], `airlines cast defines ${k}`);
  const broken = structuredClone(stories);
  broken.packs.airlines.cards.signin += ' {{cast.nobody}}';
  assert.throws(() => renderStory('airlines', DEFAULTS, broken), StoryError);
});

test('the default airline run uses the shared brand and carries no other brand, retired name or finance, health or retail wording', () => {
  const story = renderStory('airlines');
  assert.equal(story.cast.company, AIRLINE.name);
  assert.match(story.intro[0], new RegExp(`^${AIRLINE.name} lets passenger-chat-agent, its AI agent, act for its customers\\.`));
  const text = airlineRunText(story);
  for (const [name, re] of [['other brand', OTHER_BRANDS], ['retired name', RETIRED], ['other domain', OTHER_DOMAIN]]) {
    assert.doesNotMatch(text, re, name);
  }
  assert.deepEqual(findRetiredNames(text), []);
  const domain = AIRLINE.emailDomain.replace(/\./g, '\\.');
  assert.doesNotMatch(text, new RegExp(`@(?!${domain}\\b)[a-z.-]+\\.(?:com|org|net)\\b`, 'i'), 'no real mail domain');
});

test('an intentional customer cast.company override still wins over the shared airline brand', () => {
  const { config, warnings } = validateConfig({ cast: { company: OVERRIDE_BRAND } });
  assert.deepEqual(warnings, []);
  const story = renderStory('airlines', config);
  assert.equal(story.cast.company, OVERRIDE_BRAND);
  assert.ok(story.intro[0].startsWith(`${OVERRIDE_BRAND} lets passenger-chat-agent`));
});

test('the old packs keep their own brand, and no pack but airlines uses the shared airline brand', () => {
  assert.match(renderStory('banking').intro[0], /^Harbor Mutual/);
  assert.match(renderStory('healthcare').intro[0], /^Ridgeview Clinic/);
  assert.match(renderStory('retail').intro[0], /^Copperline Outfitters/);
  for (const v of ['banking', 'healthcare', 'retail']) {
    const text = JSON.stringify(renderStory(v));
    assert.ok(!text.includes(AIRLINE.name), v);
    assert.deepEqual(findRetiredNames(text), [], v);
  }
});

test('the spec notes are shared by every pack, so they carry no airline wording and no other pack\'s brand or domain', () => {
  const text = specText().join('\n');
  assert.ok(text.length > 500, 'the sweep reads the real SPEC text');
  assert.doesNotMatch(text, /airline|flight|booking|passenger|check-in|boarding/i, 'airline wording in a shared spec note');
  assert.deepEqual(findRetiredNames(text), []);
  assert.doesNotMatch(text, OTHER_BRANDS);
  assert.doesNotMatch(text, OTHER_DOMAIN);
  assert.doesNotMatch(text, RETIRED);
});

test('retired names stay out of the airline files (guard)', () => {
  for (const file of ['stories/airlines.json', 'stories/common.json', 'customer.config.example.json', 'README.md', 'CLAUDE.md', 'web/src/content.js']) {
    assert.doesNotMatch(readRoot(file), RETIRED, file);
    assert.deepEqual(findRetiredNames(readRoot(file)), [], file);
  }
  for (const file of ['customer.config.example.json', 'README.md', 'CLAUDE.md']) assert.ok(readRoot(file).includes(AIRLINE.name), file);
});

test('the shipped example config names the airline default and validates with no warning', () => {
  const example = JSON.parse(readRoot('customer.config.example.json'));
  assert.equal(example.vertical, 'airlines');
  assert.equal(example.name, `${AIRLINE.name} Agent Lab`);
  assert.equal(example.cast.company, undefined);
  const { config, warnings } = validateConfig(example);
  assert.deepEqual(warnings, []);
  assert.equal(config.vertical, 'airlines');
});

test('a fresh run (no config file) serves airlines as the default story over the API; the other packs still answer', async () => {
  const lab = await startLab();
  try {
    assert.equal((await lab.call('GET', '/api/config')).data.customer.vertical, 'airlines');
    const list = (await lab.call('GET', '/api/stories')).data;
    assert.equal(list.default, 'airlines');
    assert.deepEqual(list.verticals.map((v) => v.id), VERTICALS);
    const story = (await lab.call('GET', `/api/stories/${list.default}`)).data;
    assert.equal(story.vertical, 'airlines');
    assert.equal(story.cast.company, AIRLINE.name);
    assert.match(story.cards.device, /check-in kiosk/);
    assert.doesNotMatch(JSON.stringify(story), OTHER_BRANDS);
    assert.deepEqual(findRetiredNames([story, lab.bodies.join('\n')].map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join('\n')), []);
    assert.match((await lab.call('GET', '/api/stories/banking')).data.intro[0], /Harbor Mutual/);
    assert.equal((await lab.call('GET', '/api/stories/nope')).status, 404);
  } finally { await lab.close(); }
});
