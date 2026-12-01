import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  classifyVentilation,
  computeVentilationCoefficient,
  evaluateThresholdLocal,
  pm25Category,
  pm25ToAqiSubindex,
  windArrowRotation,
} from "../lib/air-quality";
import {
  EvaluationResponseSchema,
  ExplainResponseSchema,
  ForecastApiResponseSchema,
  ThresholdResponseSchema,
} from "../types/saansplan";
import { loadConditions } from "../lib/api";

test("ventilation coefficient converts km/h to m/s and classifies boundaries", () => {
  // 500 m * (7.2 km/h / 3.6 = 2 m/s) = 1000 m²/s -> Poor (< 2000)
  const v1 = computeVentilationCoefficient(500, 7.2);
  assert.equal(v1, 1000);
  assert.equal(classifyVentilation(v1), "Poor");

  // 1000 m * (7.2 km/h / 3.6 = 2 m/s) = 2000 m²/s -> Fair (2000..6000)
  const v2 = computeVentilationCoefficient(1000, 7.2);
  assert.equal(v2, 2000);
  assert.equal(classifyVentilation(v2), "Fair");

  // 1500 m * (14.4 km/h / 3.6 = 4 m/s) = 6000 m²/s -> Fair
  assert.equal(classifyVentilation(6000), "Fair");
  // > 6000 -> Good
  assert.equal(classifyVentilation(6001), "Good");

  // Missing inputs -> null / Unavailable
  assert.equal(computeVentilationCoefficient(null, 10), null);
  assert.equal(computeVentilationCoefficient(500, null), null);
  assert.equal(classifyVentilation(null), "Unavailable");
});

test("threshold status uses >= semantics and detects first crossing time", () => {
  const hourly = [
    { time: "2026-12-01T12:00:00+05:30", pm25: 55 },
    { time: "2026-12-01T18:00:00+05:30", pm25: 60 },
    { time: "2026-12-01T21:00:00+05:30", pm25: 95 },
  ];

  // Exact equality p50 === 60 -> likely, first crossing at 18:00
  const exact = evaluateThresholdLocal(
    { p50: 60, p90: 85, hourly },
    "pm25",
    60,
  );
  assert.equal(exact.status, "likely");
  assert.equal(exact.first_crossing_time, "2026-12-01T18:00:00+05:30");

  // p50 < threshold <= p90 -> possible
  const possible = evaluateThresholdLocal(
    { p50: 59, p90: 90, hourly },
    "pm25",
    90,
  );
  assert.equal(possible.status, "possible");
  assert.equal(possible.first_crossing_time, "2026-12-01T21:00:00+05:30");

  // p90 < threshold -> unlikely, no crossing
  const unlikely = evaluateThresholdLocal(
    { p50: 50, p90: 80, hourly },
    "pm25",
    121,
  );
  assert.equal(unlikely.status, "unlikely");
  assert.equal(unlikely.first_crossing_time, null);

  // Missing p50/p90 -> unavailable
  const unavail = evaluateThresholdLocal(
    { p50: null, p90: null, hourly: [] },
    "pm25",
    60,
  );
  assert.equal(unavail.status, "unavailable");
});

test("PM2.5 category and AQI sub-index boundaries (30/60/90/120/250)", () => {
  assert.equal(pm25Category(30), "Good");
  assert.equal(pm25ToAqiSubindex(30), 50);

  assert.equal(pm25Category(31), "Satisfactory");
  assert.equal(pm25Category(60), "Satisfactory");
  assert.equal(pm25ToAqiSubindex(60), 100);

  assert.equal(pm25Category(90), "Moderate");
  assert.equal(pm25ToAqiSubindex(90), 200);

  assert.equal(pm25Category(120), "Poor");
  assert.equal(pm25ToAqiSubindex(120), 300);

  assert.equal(pm25Category(250), "Very Poor");
  assert.equal(pm25ToAqiSubindex(250), 400);

  assert.equal(pm25Category(251), "Severe");
  assert.equal(pm25Category(null), "Unavailable");
});

test("wind arrow rotation adds 180 degrees modulo 360", () => {
  assert.equal(windArrowRotation(0), 180);
  assert.equal(windArrowRotation(90), 270);
  assert.equal(windArrowRotation(180), 0);
  assert.equal(windArrowRotation(270), 90);
  assert.equal(windArrowRotation(315), 135);
  assert.equal(windArrowRotation(null), null);
});

test("Zod schemas validate bundled demo fixtures and reject malformed payloads", () => {
  const normalRaw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "public/demo/normal.json"), "utf8"),
  );
  const evalRaw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "public/demo/evaluation.json"),
      "utf8",
    ),
  );

  assert.equal(ForecastApiResponseSchema.safeParse(normalRaw).success, true);
  assert.equal(EvaluationResponseSchema.safeParse(evalRaw).success, true);

  // Missing required fields / malformed types fail cleanly
  assert.equal(
    ForecastApiResponseSchema.safeParse({ locations: "not-an-array" }).success,
    false,
  );
  assert.equal(
    ExplainResponseSchema.safeParse({ headline: "Hi" }).success,
    false,
  );
  assert.equal(
    ThresholdResponseSchema.safeParse({
      status: "likely",
      first_crossing_time: null,
      note: "ok",
    }).success,
    true,
  );
});

test("public conditions never substitute synthetic predictions on feed failure", async () => {
  const original = globalThis.fetch;
  try {
    const location = {id:"dwarka", name:"Dwarka", coordinates:[77.044,28.592], today:70, tomorrow:null};
    globalThis.fetch = async url => {
      assert.equal(String(url), "/api/conditions");
      return Response.json({locations:[location]});
    };
    assert.equal((await loadConditions()).locations[0].tomorrow, null);
    globalThis.fetch = async () => { throw new Error("Offline"); };
    await assert.rejects(loadConditions(), /unavailable/);
  } finally { globalThis.fetch = original; }
});

test("a routine slot selects the covering provider hour across IST midnight", async () => {
  const { tomorrowSlot } = await import("../lib/ist-hour");
  const points = [{ time: "2026-12-01T18:00:00Z" }, { time: "2026-12-01T19:00:00Z" }];
  const reference = Date.parse("2026-12-01T04:30:00Z");
  assert.equal(tomorrowSlot(points, "00:00", reference), points[0]);
  assert.equal(tomorrowSlot(points, "00:30", reference), points[1]);
  assert.equal(tomorrowSlot(points, "", reference), undefined);
});
