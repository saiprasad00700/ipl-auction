import test from "node:test";
import assert from "node:assert/strict";
import { isCompletedMaidenOver } from "./cricsheetStatsUtils.js";

test("credits a completed six-legal-ball maiden", () => {
  assert.equal(isCompletedMaidenOver(0, 6), true);
});
test("does not credit a partial zero-run over as a maiden", () => {
  assert.equal(isCompletedMaidenOver(0, 4), false);
});
test("does not credit an over with charged runs", () => {
  assert.equal(isCompletedMaidenOver(1, 6), false);
});
test("does not count wides/no-balls toward completion", () => {
  assert.equal(isCompletedMaidenOver(0, 5), false);
});
