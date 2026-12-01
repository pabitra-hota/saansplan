import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  listProcessedDatasets,
  parseCsvRecord,
  readProcessedDatasetSlice,
  resolveProcessedDataset,
} from "../lib/processed-datasets";
import { GET } from "../app/api/datasets/route";

test("parseCsvRecord handles quoted commas and escaped quotes", () => {
  assert.deepEqual(
    parseCsvRecord('2015-05-02,238.0,Poor,"O3, PM2.5","say ""hi""",77.1,24'),
    ["2015-05-02", "238.0", "Poor", "O3, PM2.5", 'say "hi"', "77.1", "24"],
  );
});

test("listProcessedDatasets discovers core and weather CSV files with all_predictions first", async () => {
  const datasets = await listProcessedDatasets();
  assert.ok(datasets.length >= 8);
  assert.equal(datasets[0].id, "all_predictions.csv");
  assert.equal(datasets[0].group, "core");
  assert.ok(datasets.some((d) => d.group === "weather"));
  assert.ok(datasets[0].totalRows > 25000);
  assert.ok(datasets[0].columns.includes("pred_lgbm"));
});

test("readProcessedDatasetSlice handles pagination, raw CSV format, and multiline quoted records", async () => {
  const preds = await readProcessedDatasetSlice("all_predictions.csv", {
    page: 1,
    limit: 5,
  });
  assert.ok(preds);
  assert.equal(preds.rows.length, 5);
  assert.equal(preds.rawLines.length, 5);
  assert.equal(preds.rawCsv.split("\n").length, 6);
  assert.equal(preds.rows[0].length, preds.headers.length);

  const multiline = await readProcessedDatasetSlice("delhi_city_daily.csv", {
    page: 1,
    limit: 10,
    search: "2023-07-17",
  });
  assert.ok(multiline);
  assert.equal(multiline.filteredRows, 1);
  assert.equal(multiline.rows[0].length, multiline.headers.length);
  assert.equal(multiline.rows[0][0], "2023-07-17");
  assert.equal(multiline.rows[0][5], "46.6");
});

test("dataset API rejects path traversal and serves CSV previews and downloads", async () => {
  assert.equal(await resolveProcessedDataset("../del-dtu-cpcb-2024-25.csv"), null);
  assert.equal(await resolveProcessedDataset("../../package.json"), null);

  const badRes = await GET(
    new NextRequest("http://localhost/api/datasets?file=../del-dtu-cpcb-2024-25.csv"),
  );
  assert.equal(badRes.status, 404);

  const listRes = await GET(new NextRequest("http://localhost/api/datasets"));
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.basePath, "aimodel/data/processed");
  assert.ok(listJson.datasets.length >= 8);

  const csvRes = await GET(
    new NextRequest(
      "http://localhost/api/datasets?file=test_predictions.csv&download=1",
    ),
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/);
  assert.match(
    csvRes.headers.get("content-disposition") ?? "",
    /attachment; filename="test_predictions\.csv"/,
  );
  const csvBody = await csvRes.text();
  assert.ok(csvBody.startsWith("target,anchor,target_date,actual,"));
});

