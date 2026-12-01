import { type NextRequest } from "next/server";
import {
  listProcessedDatasets,
  readProcessedDatasetSlice,
  resolveProcessedDataset,
  streamDatasetFile,
} from "../../../lib/processed-datasets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const file = params.get("file");

  try {
    if (!file) {
      const datasets = await listProcessedDatasets();
      return Response.json(
        {
          basePath: "aimodel/data/processed",
          datasets,
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const download = params.get("download") === "1";
    const format = params.get("format");

    if (download || format === "csv") {
      const resolved = await resolveProcessedDataset(file);
      if (!resolved) {
        return Response.json({ error: "Dataset not found" }, { status: 404 });
      }
      const safeFileName = resolved.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      return new Response(streamDatasetFile(resolved.fullPath), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeFileName}"`,
          "Content-Length": String(resolved.stat.size),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }

    const rawPage = Number(params.get("page") ?? "1");
    const rawLimit = Number(params.get("limit") ?? "50");
    const page = Number.isFinite(rawPage) ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) ? rawLimit : 50;
    const search = params.get("q") ?? "";

    const slice = await readProcessedDatasetSlice(file, {
      page,
      limit,
      search,
    });
    if (!slice) {
      return Response.json({ error: "Dataset not found" }, { status: 404 });
    }

    return Response.json(slice, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "Unable to read processed datasets" },
      { status: 500 },
    );
  }
}

