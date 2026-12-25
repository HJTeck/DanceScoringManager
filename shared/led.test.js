import test from 'node:test';
import assert from 'node:assert/strict';
import { ledTheme, readPicture, screenMode } from './led.js';

const px = (...greys) => greys.flatMap((g) => Array.from({ length: 20 }, () => [g, g, g, 255]).flat());

test('LED text colour and softening follow the picture', () => {
  assert.deepEqual([readPicture(px(20)).text, readPicture(px(20)).dim], ['white', 0]);
  assert.deepEqual([readPicture(px(250)).text, readPicture(px(250)).dim], ['black', 0]);
  const busy = readPicture(px(0, 255)); // black and white mixed: either text colour needs help
  assert.ok(busy.dim >= 40 && busy.dim <= 60, String(busy.dim));
  assert.equal(readPicture([]).text, 'white');
});

test('LED theme: category background wins, manual choices beat automatic, bad values are ignored', () => {
  assert.equal(ledTheme().backdrop, null);
  assert.equal(ledTheme().text, 'white');
  const d = { backdrop: '/all.jpg', catBackdrops: { c1: '/one.jpg', c2: null } };
  assert.equal(ledTheme(d, 'c1').backdrop, '/one.jpg');
  assert.equal(ledTheme(d, 'c2').backdrop, '/all.jpg');
  const auto = { text: 'black', dim: 5, white: 50, black: 5 };
  assert.deepEqual([ledTheme(d, null, auto).text, ledTheme(d, null, auto).dim], ['black', 5]);
  assert.deepEqual([ledTheme({ ...d, text: 'white' }, null, auto).text, ledTheme({ ...d, text: 'white' }, null, auto).dim], ['white', 50]);
  assert.equal(ledTheme({ ...d, dim: 0 }, null, auto).dim, 0);
  assert.equal(ledTheme({ ...d, dim: 500 }).dim, 80);
  assert.equal(ledTheme({ ...d, dim: 'x', text: 'red' }, null, auto).dim, 5);
  assert.equal(ledTheme({ text: 'black' }).text, 'white'); // no picture: the plain dark screen
});

test('a battle category shows its bracket or the live matchup on the LED', () => {
  const battle = { type: 'battle' };
  for (const m of ['battlelist', 'qualifiers', 'bracket', 'stage', 'ranking']) assert.equal(screenMode(m, battle), 'bracket');
  assert.equal(screenMode('battle', battle), 'battle');
  assert.equal(screenMode('audition', battle), 'audition');
  assert.equal(screenMode('battlelist', undefined), 'bracket');
  assert.equal(screenMode('slides', battle), 'slides'); // general screens still work
  assert.equal(screenMode(undefined, battle), 'logo');
  for (const m of ['stage', 'ranking']) assert.equal(screenMode(m, { type: 'showcase' }), m);
});
