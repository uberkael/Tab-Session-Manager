import assert from "node:assert/strict";
import test from "node:test";
import { matchesSessionFilters, validSessionFilters } from "./sessionFilters.js";

test("rejects invalid filters", () => {
  assert.equal(validSessionFilters(null), false);
  assert.equal(validSessionFilters({}), false);
  assert.equal(validSessionFilters({ unknown: [1, 2] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [1] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [null, null] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [2, 1] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [-1, 2] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [0.5, 2] }), false);
  assert.equal(validSessionFilters({ tabsNumber: [Number.MAX_SAFE_INTEGER + 1, 2] }), false);
  assert.equal(validSessionFilters({ date: ["2026-01-01", 2] }), false);
});

test("accepts valid filters", () => {
  assert.equal(validSessionFilters({ tabsNumber: [1, null] }), true);
  assert.equal(validSessionFilters({ windowsNumber: [null, 1] }), true);
  assert.equal(validSessionFilters({ date: [-1, 0] }), true);
  assert.equal(validSessionFilters({ tabsNumber: [2, 2], date: [null, 100] }), true);
});

test("matches sessions against ranges", () => {
  const session = { tabsNumber: 5, windowsNumber: 2, date: 1000 };
  assert.equal(matchesSessionFilters(session, { tabsNumber: [1, 10] }), true);
  assert.equal(matchesSessionFilters(session, { tabsNumber: [6, null] }), false);
  assert.equal(matchesSessionFilters(session, { tabsNumber: [null, 4] }), false);
  assert.equal(matchesSessionFilters(session, { windowsNumber: [2, 2], date: [1000, 1000] }), true);
  assert.equal(matchesSessionFilters(session, { date: [1001, null] }), false);
  assert.equal(
    matchesSessionFilters({ tabsNumber: NaN, windowsNumber: 2, date: 1000 }, { tabsNumber: [1, 2] }),
    false
  );
  assert.equal(matchesSessionFilters(session, {}), true);
});
