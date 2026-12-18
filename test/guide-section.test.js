import assert from 'node:assert/strict';
import test from 'node:test';
import { currentGuideSection } from '../dashboard/src/guide-section.js';

test('the guide tracks the last heading to reach the reading line', () => {
  assert.equal(currentGuideSection([300, 700, 1000], 800, false), 0);
  assert.equal(currentGuideSection([-200, 200, 500], 800, false), 1);
  assert.equal(currentGuideSection([-200, 201, 501], 800, false), 0);
});

test('the final section is current at the bottom even if its heading is low', () => {
  assert.equal(currentGuideSection([-500, -100, 550], 800, true), 2);
});
