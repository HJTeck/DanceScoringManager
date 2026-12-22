import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COUNTRIES, NEARBY, findCountry, fromText } from './countries.js';
import { parseRoster } from './roster.js';

const short = (t) => parseRoster(t).map((r) => [r.name, r.crew, r.country || r.unknownCountry || '']);

test('every country has a flag picture', () => {
  for (const c of [...Object.keys(COUNTRIES), ...NEARBY]) assert.ok(COUNTRIES[c] && fs.existsSync(new URL(`../client/public/flags/${c}.svg`, import.meta.url)), c);
});

test('country names are recognised however they are written', () => {
  for (const [t, c] of [['Japan', 'jp'], [' south korea ', 'kr'], ['Korea', 'kr'], ['USA', 'us'], ['U.K.', 'gb'], ['The Philippines', 'ph'], ['Viet Nam', 'vn'], ['Türkiye', 'tr'], ['Curacao', 'cw']]) assert.equal(findCountry(t), c, t);
  for (const t of ['KL', 'Penang', 'Johor', 'Sabah', 'MY', 'SIN', '', null]) assert.equal(findCountry(t), null, String(t));
  assert.equal(findCountry('MY', { codes: true }), 'my');
  assert.equal(findCountry('jpn', { codes: true }), 'jp');
});

test('pasted list: state, country, or both', () => {
  assert.deepEqual(short('1, Jane, Penang\n2, Yuki, Japan\n3, Min-ho, Soul Crew, South Korea\n4, Ali, Malaysia, Sabah\n5, Tan, KL, SG\nSolo'), [
    ['Jane', 'Penang', ''], ['Yuki', '', 'jp'], ['Min-ho', 'Soul Crew', 'kr'], ['Ali', 'Sabah', 'my'], ['Tan', 'KL', 'sg'], ['Solo', '', '']]);
  assert.deepEqual(short('No\tName\tCountry\tCrew\n1\tAda\tMY\tNova\n2\tBo\tJapn\tZen\n3\tCy\t\tJordan'), [['Ada', 'Nova', 'my'], ['Bo', 'Zen', 'Japn'], ['Cy', 'Jordan', '']]);
  assert.deepEqual(short('Name, State\nJane, Perak'), [['Jane', 'Perak', '']]);
});

test('line under the name', () => {
  assert.equal(fromText({ country: 'jp', crew: 'Zen' }), 'Japan · Zen');
  assert.equal(fromText({ crew: 'Penang' }), 'Penang');
  assert.equal(fromText({ country: 'zz' }), '');
});
