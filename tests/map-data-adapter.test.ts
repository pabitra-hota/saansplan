import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adapt } from "../lib/map-data-adapter";
test("invalid and absent surfaces preserve localities", () => {
  const raw = JSON.parse(readFileSync("public/forecast.json", "utf8"));
  assert.equal(adapt(raw).map_surfaces.length, 4);
  for (const map_surfaces of [undefined, [{}]]) {
    const data = adapt({ ...raw, map_surfaces });
    assert.equal(data.locations.length, 20);
    assert.equal(data.map_surfaces.length, 0);
  }
});
test("grid validation preserves missing cells and rejects ragged rows", () => {
  const raw = JSON.parse(readFileSync("public/forecast.json", "utf8"));
  const base = {
    ...raw.map_surfaces[0],
    surface_kind: "modeled",
    is_synthetic: false,
    geojson: { type: "FeatureCollection", features: [] },
  };
  const grid = {
    northwest: [77, 29],
    southeast: [78, 28],
    values: [
      [null, 60],
      [70, 80],
    ],
  };
  assert.deepEqual(
    adapt({ map_surfaces: [{ ...base, grid }] }).map_surfaces[0].grid,
    grid,
  );
  assert.equal(
    adapt({
      map_surfaces: [{ ...base, grid: { ...grid, values: [[60], [70, 80]] } }],
    }).map_surfaces.length,
    0,
  );
});
