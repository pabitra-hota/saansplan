import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../app/api/conditions/route";
import { istHourKey, parseIstHour } from "../lib/ist-hour";

test("IST calendar rejects rolled dates and preserves local midnight", () => {
  assert.ok(Number.isNaN(parseIstHour("2025-02-30T10")));
  assert.equal(istHourKey(Date.parse("2025-03-31T18:30:00Z")), "2025-04-01T00");
});

test("calendar returns registered stations and their archived hour", async () => {
  const at = async (hour: string) =>
    GET(new Request("http://localhost/api/conditions?hour=" + hour));
  const result = await (await at("2025-04-01T19")).json();
  assert.deepEqual(
    result.locations.map((loc: { id: string }) => loc.id),
    ["delhi", "dtu", "ihbas", "ito", "sirifort"],
  );
  assert.deepEqual(result.locations[1].current_air, {
    time: "2025-04-01T13:30:00.000Z",
    pm25: 21.6,
  });
  assert.equal(result.locations[0].current_air, undefined);
  assert.equal((await at("2025-02-30T10")).status, 400);
});

test("historical calendar preserves legacy AQI units and city daily values", async () => {
  const { ForecastApiResponseSchema } = await import("../types/saansplan");
  const archive = async (key: string) =>
    ForecastApiResponseSchema.parse(
      await (
        await GET(new Request("http://localhost/api/conditions?hour=" + key))
      ).json(),
    );
  const old = await archive("2017-01-01T00");
  assert.equal(
    old.locations.find((l) => l.id === "dtu")?.hourly_aqi_unverified?.value,
    434,
  );
  assert.equal(
    old.locations.find((l) => l.id === "ito")?.hourly_aqi_unverified,
    undefined,
  );
  assert.equal(old.locations[1].current_air, undefined);
  assert.deepEqual(old.locations[0].daily_observation, {
    date: "2017-01-01",
    pm25: 204.9,
    aqi: 344,
  });
  const later = await archive("2026-06-01T12");
  assert.equal(later.locations[0].daily_observation?.pm25, 37.7);
  assert.equal(later.saved_prediction?.issue_date, "2026-05-31");
  const first = await archive("2025-03-11T18");
  assert.equal(first.saved_prediction?.aqi, 212.95686226157827);
  assert.equal(
    (await archive("2025-03-11T17")).saved_prediction?.issue_date,
    "2025-03-10",
  );
  assert.ok(
    first.locations.find((l) => l.id === "ito")?.daily_observation?.pm25,
  );
});
