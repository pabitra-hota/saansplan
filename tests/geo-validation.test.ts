import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { collection } from "../lib/geo-validation";
test("all bundled fixtures validate", () => {
  for (const name of ["today", "tomorrow", "severe", "uncertain"])
    collection.parse(
      JSON.parse(readFileSync("public/geo/demo-" + name + ".geojson", "utf8")),
    );
});
test("invalid ring rejected", () => {
  const fc = JSON.parse(readFileSync("public/geo/demo-severe.geojson", "utf8"));
  fc.features[0].geometry.coordinates[0][0] = [300, 150];
  assert.equal(collection.safeParse(fc).success, false);
});
test("empty rings and contradictory readings are rejected without throwing", () => {
  const example = () =>
    JSON.parse(readFileSync("public/geo/demo-severe.geojson", "utf8"));
  const badRing = example();
  badRing.features[0].geometry.coordinates = [[]];
  assert.equal(collection.safeParse(badRing).success, false);
  const badSeverity = example();
  badSeverity.features[0].properties.severity = "Good";
  assert.equal(collection.safeParse(badSeverity).success, false);
});
