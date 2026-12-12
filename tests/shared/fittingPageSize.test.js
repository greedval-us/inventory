import test from 'node:test';
import assert from 'node:assert/strict';
import { fittingPageSize } from '../../src/renderer/registry/fittingPageSize.js';

const section = { heights: [20, 55, 80], total: 8, offset: 0, pagerHeight: 30 };

test('uses measured row bottoms and reserves space for the pager', () => {
  assert.equal(fittingPageSize([section], 85, 3), 2);
  assert.equal(fittingPageSize([section], 84.5, 3), 1);
  assert.equal(fittingPageSize([section], 49, 3), 0);
});

test('selects one size for all sections and counts only the pagers that are needed', () => {
  const short = { ...section, heights: [35], total: 1 };
  assert.equal(fittingPageSize([section, short], 120, 3), 2);
  assert.equal(fittingPageSize([section, short], 119, 3), 1);
});

test('a last page keeps the previous button and counts only its remaining rows', () => {
  const tail = { ...section, offset: 7, heights: [25] };
  assert.equal(fittingPageSize([tail], 54, 1), 0);
  assert.equal(fittingPageSize([tail, section], 140, 3), 2);
});

test('estimates unloaded rows from the average height without exceeding the limit', () => {
  const partial = { ...section, heights: [10, 40] };
  assert.equal(fittingPageSize([partial], 110, 5), 4);
  assert.equal(fittingPageSize([partial], 110, 3), 3);
});

test('an empty tbody requires a fallback while the empty-state row occupies its measured height', () => {
  const empty = { ...section, total: 0, heights: [] };
  assert.equal(fittingPageSize([section, empty], 500, 3), 0);
  assert.equal(fittingPageSize([{ ...empty, heights: [38] }], 37, 1), 0);
  assert.equal(fittingPageSize([{ ...empty, heights: [38] }], 38, 1), 1);
});
