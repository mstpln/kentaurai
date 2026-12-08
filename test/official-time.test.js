import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOfficialStockholmTime, officialScheduledStartAt } from '../src/official-time.js';

test('official Stockholm wall time resolves winter and summer to explicit UTC', () => {
  assert.equal(normalizeOfficialStockholmTime('2026-12-05T15:00:00'), '2026-12-05T14:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2027-06-05T15:00:00'), '2027-06-05T13:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2026-12-05 15:00:00.125'), '2026-12-05T14:00:00.125Z');
  assert.equal(normalizeOfficialStockholmTime('2026-12-05T00:15'), '2026-12-04T23:15:00.000Z');
});

test('explicit source offsets remain authoritative, including a repeated DST hour', () => {
  assert.equal(normalizeOfficialStockholmTime('2026-12-05T15:00:00Z'), '2026-12-05T15:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2026-12-05T15:00:00+02:00'), '2026-12-05T13:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2026-12-05T15:00:00+0200'), '2026-12-05T13:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2027-10-31T02:30:00+02:00'), '2027-10-31T00:30:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2027-10-31T02:30:00+01:00'), '2027-10-31T01:30:00.000Z');
});

test('invalid, nonexistent and ambiguous official wall times stay unknown', () => {
  for (const value of [null, true, '', 'not-a-time', '2027-02-29T15:00:00', '2026-12-05T24:00:00',
    '2026-12-05T15:60:00', '2026-12-05T15:00:00+24:00', '2026-12-05T15:00:00+01:60',
    '2027-03-28T02:30:00', '2027-10-31T02:30:00']) {
    assert.equal(normalizeOfficialStockholmTime(value), null, String(value));
  }
  assert.equal(normalizeOfficialStockholmTime('2027-03-28T01:59:59'), '2027-03-28T00:59:59.000Z');
  assert.equal(normalizeOfficialStockholmTime('2027-03-28T03:00:00'), '2027-03-28T01:00:00.000Z');
  assert.equal(normalizeOfficialStockholmTime('2027-10-31T03:00:00'), '2027-10-31T02:00:00.000Z');
});

test('only V75 canonical writes adopt the new time convention', () => {
  const raw = '2026-12-05T15:00:00';
  assert.equal(officialScheduledStartAt(raw, 'V75'), '2026-12-05T14:00:00.000Z');
  for (const type of ['V85', 'V86', null]) assert.equal(officialScheduledStartAt(raw, type), raw);
});
