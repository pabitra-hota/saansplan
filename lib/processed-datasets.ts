import { createReadStream, type Stats } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";

export const PROCESSED_DATA_DIR = path.resolve(
  process.cwd(),
  "aimodel",
  "data",
  "processed",
);

export type DatasetGroup = "core" | "weather";

export interface ProcessedDatasetInfo {
  id: string;
  name: string;
  group: DatasetGroup;
  relativePath: string;
  sizeBytes: number;
  updatedAt: string;
  totalRows: number;
  columns: string[];
}

export interface ProcessedDatasetSlice {
  dataset: ProcessedDatasetInfo;
  page: number;
  limit: number;
  totalPages: number;
  filteredRows: number;
  headers: string[];
  headerLine: string;
  rows: string[][];
  rawLines: string[];
  rawCsv: string;
}

interface CachedMeta {
  mtimeMs: number;
  sizeBytes: number;
  totalRows: number;
  columns: string[];
  headerLine: string;
}

const metaCache = new Map<string, CachedMeta>();

function countQuotes(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 34) count++;
  }
  return count;
}

/** Parse a single RFC-4180 CSV record into string fields. */
export function parseCsvRecord(record: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < record.length; i++) {
    const ch = record[i];
    if (inQuotes) {
      if (ch === '"') {
        if (record[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

async function iterateCsvRecords(
  fullPath: string,
  onRecord: (record: string, recordIndex: number) => boolean | void,
): Promise<void> {
  const stream = createReadStream(fullPath, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  let buffer = "";
  let quoteCount = 0;
  let recordIndex = 0;
  let stopped = false;

  try {
    for await (const rawLine of rl) {
      const line =
        recordIndex === 0 && buffer === "" && rawLine.startsWith("\uFEFF")
          ? rawLine.slice(1)
          : rawLine;

      if (buffer === "") {
        if (line === "") continue;
        buffer = line;
        quoteCount = countQuotes(line);
      } else {
        buffer += "\n" + line;
        quoteCount += countQuotes(line);
      }

      if (quoteCount % 2 === 0) {
        const shouldContinue = onRecord(buffer, recordIndex);
        recordIndex++;
        buffer = "";
        quoteCount = 0;
        if (shouldContinue === false) {
          stopped = true;
          break;
        }
      }
    }

    if (!stopped && buffer !== "") {
      onRecord(buffer, recordIndex);
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

async function getDatasetMeta(
  fullPath: string,
  fileStat: Stats,
): Promise<CachedMeta> {
  const cached = metaCache.get(fullPath);
  if (
    cached &&
    cached.mtimeMs === fileStat.mtimeMs &&
    cached.sizeBytes === fileStat.size
  ) {
    return cached;
  }

  let headerLine = "";
  let columns: string[] = [];
  let totalRows = 0;

  await iterateCsvRecords(fullPath, (record, idx) => {
    if (idx === 0) {
      headerLine = record;
      columns = parseCsvRecord(record);
    } else {
      totalRows++;
    }
  });

  const computed: CachedMeta = {
    mtimeMs: fileStat.mtimeMs,
    sizeBytes: fileStat.size,
    totalRows,
    columns,
    headerLine,
  };
  metaCache.set(fullPath, computed);
  return computed;
}

interface DiscoveredFile {
  id: string;
  name: string;
  group: DatasetGroup;
  relativePath: string;
  fullPath: string;
  stat: Stats;
}

async function discoverCsvFiles(baseDir: string): Promise<DiscoveredFile[]> {
  const results: DiscoveredFile[] = [];

  const rootEntries = await readdir(baseDir, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of rootEntries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".csv")) continue;
    const fullPath = path.join(baseDir, entry.name);
    const fileStat = await stat(fullPath);
    results.push({
      id: entry.name,
      name: entry.name,
      group: "core",
      relativePath: `aimodel/data/processed/${entry.name}`,
      fullPath,
      stat: fileStat,
    });
  }

  const weatherDir = path.join(baseDir, "weather");
  const weatherEntries = await readdir(weatherDir, {
    withFileTypes: true,
  }).catch(() => []);
  for (const entry of weatherEntries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".csv")) continue;
    const fullPath = path.join(weatherDir, entry.name);
    const fileStat = await stat(fullPath);
    const id = `weather/${entry.name}`;
    results.push({
      id,
      name: entry.name,
      group: "weather",
      relativePath: `aimodel/data/processed/${id}`,
      fullPath,
      stat: fileStat,
    });
  }

  results.sort((a, b) => {
    if (a.group !== b.group) return a.group === "core" ? -1 : 1;
    if (a.id === "all_predictions.csv") return -1;
    if (b.id === "all_predictions.csv") return 1;
    return a.id.localeCompare(b.id);
  });

  return results;
}

function toDatasetInfo(
  file: DiscoveredFile,
  meta: CachedMeta,
): ProcessedDatasetInfo {
  return {
    id: file.id,
    name: file.name,
    group: file.group,
    relativePath: file.relativePath,
    sizeBytes: file.stat.size,
    updatedAt: file.stat.mtime.toISOString(),
    totalRows: meta.totalRows,
    columns: meta.columns,
  };
}

/** List all processed CSV datasets inside aimodel/data/processed (and weather/). */
export async function listProcessedDatasets(
  baseDir = PROCESSED_DATA_DIR,
): Promise<ProcessedDatasetInfo[]> {
  const discovered = await discoverCsvFiles(baseDir);
  const infos: ProcessedDatasetInfo[] = [];
  for (const file of discovered) {
    const meta = await getDatasetMeta(file.fullPath, file.stat);
    infos.push(toDatasetInfo(file, meta));
  }
  return infos;
}

/** Resolve and validate a dataset ID against discovered files under baseDir. */
export async function resolveProcessedDataset(
  requestedId: string,
  baseDir = PROCESSED_DATA_DIR,
): Promise<DiscoveredFile | null> {
  const normalized = requestedId.trim().replaceAll("\\", "/");
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized.startsWith("/") ||
    normalized.split("/").includes("..")
  ) {
    return null;
  }

  const discovered = await discoverCsvFiles(baseDir);
  return discovered.find((f) => f.id === normalized) ?? null;
}

/** Read a paginated, optionally filtered slice of a processed CSV dataset. */
export async function readProcessedDatasetSlice(
  requestedId: string,
  options: { page?: number; limit?: number; search?: string } = {},
  baseDir = PROCESSED_DATA_DIR,
): Promise<ProcessedDatasetSlice | null> {
  const file = await resolveProcessedDataset(requestedId, baseDir);
  if (!file) return null;

  const meta = await getDatasetMeta(file.fullPath, file.stat);
  const limit = Math.min(200, Math.max(1, Math.floor(options.limit ?? 50)));
  const requestedPage = Math.max(1, Math.floor(options.page ?? 1));
  const query = (options.search ?? "").trim().toLowerCase();

  if (!query) {
    const totalPages = Math.max(1, Math.ceil(meta.totalRows / limit));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * limit;
    const end = offset + limit;
    const rawLines: string[] = [];
    const rows: string[][] = [];

    await iterateCsvRecords(file.fullPath, (record, idx) => {
      if (idx === 0) return true;
      const dataIndex = idx - 1;
      if (dataIndex >= offset && dataIndex < end) {
        rawLines.push(record);
        rows.push(parseCsvRecord(record));
      }
      if (dataIndex + 1 >= end) return false;
      return true;
    });

    const rawCsv = meta.headerLine
      ? [meta.headerLine, ...rawLines].join("\n")
      : rawLines.join("\n");

    return {
      dataset: toDatasetInfo(file, meta),
      page,
      limit,
      totalPages,
      filteredRows: meta.totalRows,
      headers: meta.columns,
      headerLine: meta.headerLine,
      rows,
      rawLines,
      rawCsv,
    };
  }

  const matchingRecords: string[] = [];
  await iterateCsvRecords(file.fullPath, (record, idx) => {
    if (idx === 0) return true;
    if (record.toLowerCase().includes(query)) {
      matchingRecords.push(record);
    }
  });

  const filteredRows = matchingRecords.length;
  const totalPages = Math.max(1, Math.ceil(filteredRows / limit));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * limit;
  const rawLines = matchingRecords.slice(offset, offset + limit);
  const rows = rawLines.map(parseCsvRecord);
  const rawCsv = meta.headerLine
    ? [meta.headerLine, ...rawLines].join("\n")
    : rawLines.join("\n");

  return {
    dataset: toDatasetInfo(file, meta),
    page,
    limit,
    totalPages,
    filteredRows,
    headers: meta.columns,
    headerLine: meta.headerLine,
    rows,
    rawLines,
    rawCsv,
  };
}

/** Create a Web ReadableStream for downloading/viewing a full CSV file. */
export function streamDatasetFile(fullPath: string): ReadableStream<Uint8Array> {
  const nodeStream = createReadStream(fullPath);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: string | Buffer) => {
        const bytes =
          typeof chunk === "string"
            ? new TextEncoder().encode(chunk)
            : new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        controller.enqueue(bytes);
      });
      nodeStream.on("end", () => {
        controller.close();
      });
      nodeStream.on("error", (err) => {
        controller.error(err);
      });
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

