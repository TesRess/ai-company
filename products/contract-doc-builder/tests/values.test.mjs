// 表示の形（formatMoney / formatDateJa）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { need } from './helpers/core.mjs';

test('formatMoney: 33000000 → 33,000,000（「円」は付けない）', () => {
  const { formatMoney } = need('formatMoney');
  assert.equal(formatMoney(33000000), '33,000,000');
  assert.equal(formatMoney(30000000), '30,000,000');
  assert.equal(formatMoney(100000), '100,000');
  assert.equal(formatMoney(999), '999');
  assert.equal(formatMoney(0), '0');
});

test('formatDateJa: 2026-12-10 → 2026年12月10日、月日は0で埋めない', () => {
  const { formatDateJa } = need('formatDateJa');
  assert.equal(formatDateJa('2026-12-10'), '2026年12月10日');
  assert.equal(formatDateJa('2027-03-15'), '2027年3月15日');
  assert.equal(formatDateJa('2027-01-05'), '2027年1月5日');
});
