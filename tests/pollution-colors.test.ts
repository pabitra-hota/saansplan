import test from "node:test";
import assert from "node:assert/strict";
import { band } from "../lib/pollution-colors";
test("PM2.5 boundaries and unavailable readings", () =>
  assert.deepEqual(
    [0, 30, 30.1, 60, 90, 120, 250, 251, null, -1].map((v) => band(v)[0]),
    [
      "Good",
      "Good",
      "Satisfactory",
      "Satisfactory",
      "Moderate",
      "Poor",
      "Very Poor",
      "Severe",
      "Insufficient data",
      "Insufficient data",
    ],
  ));
test("prescribed category colors match the active metric", () => {
  assert.deepEqual(
    [0, 31, 61, 91, 121, 251, null].map((v) => band(v)[2]),
    [
      "#22C55E",
      "#84CC16",
      "#EAB308",
      "#F97316",
      "#EF4444",
      "#881337",
      "#94a3b8",
    ],
  );
});
