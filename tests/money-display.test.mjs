import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMoneyByType,
  formatPeriodLabel,
  getCurrentPeriod,
} from '../src/lib/utils.ts';

test('expenses and liabilities are displayed with a negative sign', () => {
  assert.equal(formatMoneyByType(1955000, 'expense'), '-Rp 1.955.000');
  assert.equal(formatMoneyByType(85000, 'expense'), '-Rp 85.000');
  assert.equal(formatMoneyByType(1500000, 'expense'), '-Rp 1.500.000');
  // Already-negative values (e.g. investment loss) must not flip to positive.
  assert.equal(formatMoneyByType(-50000, 'expense'), '-Rp 50.000');
});

test('income is displayed with a positive sign', () => {
  assert.equal(formatMoneyByType(1955000, 'income'), '+Rp 1.955.000');
  assert.equal(formatMoneyByType(-50000, 'income'), '-Rp 50.000');
  assert.equal(formatMoneyByType(0, 'income'), 'Rp 0');
});

test('neutral, balance and transfer amounts keep their natural sign', () => {
  assert.equal(formatMoneyByType(1500000, 'neutral'), 'Rp 1.500.000');
  assert.equal(formatMoneyByType(1500000, 'balance'), 'Rp 1.500.000');
  assert.equal(formatMoneyByType(-1500000, 'balance'), '-Rp 1.500.000');
  assert.equal(formatMoneyByType(85000, 'transfer'), 'Rp 85.000');
});

test('investment transactions follow cash-flow sign semantics', () => {
  assert.equal(formatMoneyByType(1000000, 'investment_buy'), '-Rp 1.000.000');
  assert.equal(formatMoneyByType(1000000, 'investment_sell'), '+Rp 1.000.000');
});

test('explicit showSign still adds a sign to neutral positive amounts', () => {
  assert.equal(formatMoneyByType(1000, 'neutral', { showSign: true }), '+Rp 1.000');
  assert.equal(formatMoneyByType(-1000, 'neutral', { showSign: true }), '-Rp 1.000');
});

test('current period label reflects the given month and year', () => {
  const period = getCurrentPeriod(new Date(Date.UTC(2026, 11, 28)));
  assert.equal(period, '2026-12');
  assert.equal(formatPeriodLabel(period), 'Desember 2026');
});
