"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  Search,
  Table,
} from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { CardSkeleton } from "../../components/ui/cards";

interface ProcessedDatasetInfo {
  id: string;
  name: string;
  group: "core" | "weather";
  relativePath: string;
  sizeBytes: number;
  updatedAt: string;
  totalRows: number;
  columns: string[];
}

interface ProcessedDatasetSlice {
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function DatasetsPage() {
  const { language } = useSaansPlan();
  const hi = language === "hi";

  const [datasets, setDatasets] = useState<ProcessedDatasetInfo[]>([]);
  const [basePath, setBasePath] = useState("aimodel/data/processed");
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState(false);

  const [groupFilter, setGroupFilter] = useState<"all" | "core" | "weather">(
    "all",
  );
  const [selectedId, setSelectedId] = useState<string>("");
  const [viewMode, setViewMode] = useState<"table" | "csv">("table");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [slice, setSlice] = useState<ProcessedDatasetSlice | null>(null);
  const [loadingSlice, setLoadingSlice] = useState(false);
  const [sliceError, setSliceError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingList(true);
    setListError(false);

    fetch("/api/datasets", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load datasets");
        return (await res.json()) as {
          basePath: string;
          datasets: ProcessedDatasetInfo[];
        };
      })
      .then((data) => {
        setBasePath(data.basePath);
        setDatasets(data.datasets);
        setSelectedId((prev) => {
          if (prev && data.datasets.some((d) => d.id === prev)) return prev;
          const requested =
            typeof window !== "undefined"
              ? new URLSearchParams(window.location.search).get("file")
              : null;
          if (requested && data.datasets.some((d) => d.id === requested)) {
            return requested;
          }
          return (
            data.datasets.find((d) => d.id === "all_predictions.csv")?.id ??
            data.datasets[0]?.id ??
            ""
          );
        });
        setLoadingList(false);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setListError(true);
        setLoadingList(false);
      });

    return () => controller.abort();
  }, [reloadTick]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const filteredDatasets = useMemo(() => {
    if (groupFilter === "all") return datasets;
    return datasets.filter((d) => d.group === groupFilter);
  }, [datasets, groupFilter]);

  const coreDatasets = useMemo(
    () => datasets.filter((d) => d.group === "core"),
    [datasets],
  );
  const weatherDatasets = useMemo(
    () => datasets.filter((d) => d.group === "weather"),
    [datasets],
  );

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setLoadingSlice(true);
    setSliceError(false);

    const params = new URLSearchParams({
      file: selectedId,
      page: String(page),
      limit: String(limit),
    });
    if (searchQuery) params.set("q", searchQuery);

    fetch(`/api/datasets?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to read CSV dataset");
        return (await res.json()) as ProcessedDatasetSlice;
      })
      .then((data) => {
        setSlice(data);
        if (data.page !== page) setPage(data.page);
        setLoadingSlice(false);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setSliceError(true);
        setLoadingSlice(false);
      });

    return () => controller.abort();
  }, [selectedId, page, limit, searchQuery, reloadTick]);

  function selectDataset(id: string) {
    setSelectedId(id);
    setPage(1);
    setCopied(false);
  }

  async function copyVisibleCsv() {
    if (!slice?.rawCsv) return;
    try {
      await navigator.clipboard.writeText(slice.rawCsv);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Clipboard permission unavailable */
    }
  }

  const activeMeta =
    slice?.dataset ?? datasets.find((d) => d.id === selectedId) ?? null;

  const downloadHref = selectedId
    ? `/api/datasets?file=${encodeURIComponent(selectedId)}&download=1`
    : "#";
  const rawEndpointHref = selectedId
    ? `/api/datasets?file=${encodeURIComponent(selectedId)}&format=csv`
    : "#";

  const startRow =
    slice && slice.filteredRows > 0 ? (slice.page - 1) * slice.limit + 1 : 0;
  const endRow = slice
    ? Math.min(slice.page * slice.limit, slice.filteredRows)
    : 0;

  if (loadingList) {
    return (
      <div className="space-y-6">
        <CardSkeleton lines={4} />
        <CardSkeleton lines={8} />
      </div>
    );
  }

  if (listError) {
    return (
      <section
        className="rounded-2xl border p-6 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h1 className="text-xl font-bold">
          {hi ? "प्रोसेस्ड डेटासेट (CSV)" : "Processed Datasets (CSV)"}
        </h1>
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          {hi
            ? "प्रोसेस्ड डेटासेट सूची लोड नहीं हो सकी।"
            : "Could not load processed datasets list."}
        </p>
        <button
          type="button"
          onClick={() => setReloadTick((v) => v + 1)}
          className="min-h-[40px] rounded-xl px-4 text-xs font-semibold text-white"
          style={{ background: "var(--teal)" }}
        >
          {hi ? "पुनः प्रयास करें" : "Retry"}
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section
        className="rounded-2xl border p-5 md:p-6 space-y-3"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <FileSpreadsheet size={22} style={{ color: "var(--teal)" }} />
              {hi ? "प्रोसेस्ड डेटासेट (CSV)" : "Processed Datasets (CSV)"}
            </h1>
            <p className="text-xs sm:text-sm" style={{ color: "var(--muted)" }}>
              {hi
                ? `${basePath} में सहेजे गए मॉडल और मौसम डेटा को CSV प्रारूप में देखें और डाउनलोड करें।`
                : `Browse, inspect, and download processed model & weather datasets from ${basePath} in CSV format.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className="rounded-full border px-3 py-1 font-semibold"
              style={{ borderColor: "var(--line)", color: "var(--teal)" }}
            >
              {datasets.length} {hi ? "CSV फ़ाइलें" : "CSV files"}
            </span>
            {activeMeta && (
              <span
                className="rounded-full border px-3 py-1 font-medium"
                style={{ borderColor: "var(--line)", color: "var(--muted)" }}
              >
                {activeMeta.totalRows.toLocaleString()} {hi ? "पंक्तियाँ" : "rows"} ·{" "}
                {activeMeta.columns.length} {hi ? "कॉलम" : "cols"} ·{" "}
                {formatBytes(activeMeta.sizeBytes)}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Dataset Selector */}
      <section
        className="rounded-2xl border p-5 space-y-4"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  key: "all",
                  label: `${hi ? "सभी" : "All"} (${datasets.length})`,
                },
                {
                  key: "core",
                  label: `${hi ? "मुख्य डेटासेट" : "Core datasets"} (${coreDatasets.length})`,
                },
                {
                  key: "weather",
                  label: `${hi ? "मौसम डेटा" : "Weather cache"} (${weatherDatasets.length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setGroupFilter(tab.key);
                  const nextList =
                    tab.key === "all"
                      ? datasets
                      : datasets.filter((d) => d.group === tab.key);
                  if (
                    nextList.length > 0 &&
                    !nextList.some((d) => d.id === selectedId)
                  ) {
                    selectDataset(nextList[0].id);
                  }
                }}
                className={`min-h-[36px] rounded-xl border px-3 text-xs font-semibold transition ${
                  groupFilter === tab.key ? "text-white" : ""
                }`}
                style={{
                  borderColor:
                    groupFilter === tab.key ? "var(--teal)" : "var(--line)",
                  background:
                    groupFilter === tab.key ? "var(--teal)" : "transparent",
                  color: groupFilter === tab.key ? undefined : "var(--ink)",
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs min-w-[240px] flex-1 sm:flex-initial">
            <label
              htmlFor="dataset-select"
              className="font-semibold shrink-0"
              style={{ color: "var(--muted)" }}
            >
              {hi ? "फ़ाइल चुनें:" : "Dataset:"}
            </label>
            <select
              id="dataset-select"
              value={selectedId}
              onChange={(e) => selectDataset(e.target.value)}
              className="min-h-[38px] w-full sm:w-72 rounded-xl border px-3 text-xs font-medium"
              style={{
                background: "var(--page)",
                borderColor: "var(--line)",
                color: "var(--ink)",
              }}
            >
              {filteredDatasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id} ({d.totalRows.toLocaleString()} rows ·{" "}
                  {formatBytes(d.sizeBytes)})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Core quick-select chips */}
        {groupFilter !== "weather" && coreDatasets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {coreDatasets.map((d) => {
              const active = d.id === selectedId;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => selectDataset(d.id)}
                  className="rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition"
                  style={{
                    borderColor: active ? "var(--teal)" : "var(--line)",
                    background: active ? "var(--mist)" : "var(--page)",
                    color: active ? "var(--teal)" : "var(--ink)",
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  {d.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Dataset Viewer */}
      {activeMeta && (
        <section
          className="rounded-2xl border p-5 space-y-4"
          style={{ background: "var(--panel)", borderColor: "var(--line)" }}
        >
          {/* Meta & actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--line)" }}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-sm sm:text-base font-bold">
                  {activeMeta.relativePath}
                </h2>
                <span
                  className="rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{ background: "var(--mist)", color: "var(--teal)" }}
                >
                  CSV
                </span>
              </div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                {hi ? "अंतिम अपडेट:" : "Updated:"}{" "}
                {new Date(activeMeta.updatedAt).toLocaleString(language, {
                  timeZone: "Asia/Kolkata",
                  dateStyle: "medium",
                  timeStyle: "short",
                })}{" "}
                IST · {activeMeta.columns.length}{" "}
                {hi ? "कॉलम" : "columns"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-xl border p-0.5"
                style={{ borderColor: "var(--line)", background: "var(--page)" }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                    viewMode === "table" ? "text-white" : ""
                  }`}
                  style={{
                    background:
                      viewMode === "table" ? "var(--teal)" : "transparent",
                    color: viewMode === "table" ? undefined : "var(--ink)",
                  }}
                >
                  <Table size={14} />
                  {hi ? "तालिका" : "CSV Table"}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("csv")}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                    viewMode === "csv" ? "text-white" : ""
                  }`}
                  style={{
                    background:
                      viewMode === "csv" ? "var(--teal)" : "transparent",
                    color: viewMode === "csv" ? undefined : "var(--ink)",
                  }}
                >
                  <FileCode2 size={14} />
                  {hi ? "कच्चा CSV" : "Raw CSV"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void copyVisibleCsv()}
                disabled={!slice?.rawCsv}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold disabled:opacity-40"
                style={{ borderColor: "var(--line)" }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied
                  ? hi
                    ? "कॉपी हो गया"
                    : "Copied"
                  : hi
                    ? "CSV कॉपी"
                    : "Copy CSV"}
              </button>

              <a
                href={rawEndpointHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold no-underline"
                style={{ borderColor: "var(--line)", color: "var(--ink)" }}
              >
                <ExternalLink size={14} />
                {hi ? "CSV खोलें" : "Open .csv"}
              </a>

              <a
                href={downloadHref}
                download={activeMeta.name}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white no-underline"
                style={{ background: "var(--teal)" }}
              >
                <Download size={14} />
                {hi ? "CSV डाउनलोड" : "Download .csv"}
              </a>
            </div>
          </div>

          {/* Search & Page Size */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="flex min-h-[40px] flex-1 min-w-[220px] max-w-md items-center gap-2 rounded-xl border px-3"
              style={{ borderColor: "var(--line)", background: "var(--page)" }}
            >
              <Search size={15} style={{ color: "var(--muted)" }} />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  hi
                    ? "पंक्तियों में खोजें (तारीख, स्टेशन, मान)…"
                    : "Filter rows (date, split, station, value)…"
                }
                aria-label="Filter CSV rows"
                className="w-full bg-transparent text-xs outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  className="text-[11px] font-semibold"
                  style={{ color: "var(--teal)" }}
                >
                  {hi ? "साफ़ करें" : "Clear"}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label
                htmlFor="csv-limit"
                className="flex items-center gap-1.5"
                style={{ color: "var(--muted)" }}
              >
                <span>{hi ? "पंक्तियाँ/पेज:" : "Rows/page:"}</span>
                <select
                  id="csv-limit"
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                  className="rounded-lg border px-2 py-1 text-xs font-semibold"
                  style={{
                    borderColor: "var(--line)",
                    background: "var(--page)",
                    color: "var(--ink)",
                  }}
                >
                  {[25, 50, 100, 200].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>

              {slice && (
                <span style={{ color: "var(--muted)" }}>
                  {slice.filteredRows > 0
                    ? hi
                      ? `${startRow}–${endRow} / ${slice.filteredRows.toLocaleString()}`
                      : `Showing ${startRow}–${endRow} of ${slice.filteredRows.toLocaleString()}`
                    : hi
                      ? "कोई पंक्ति नहीं मिली"
                      : "No matching rows"}
                  {searchQuery
                    ? ` (${hi ? "कुल" : "from"} ${activeMeta.totalRows.toLocaleString()})`
                    : ""}
                </span>
              )}
            </div>
          </div>

          {/* Columns strip */}
          <details className="text-xs">
            <summary
              className="cursor-pointer font-semibold select-none"
              style={{ color: "var(--muted)" }}
            >
              {hi
                ? `CSV कॉलम स्कीमा (${activeMeta.columns.length})`
                : `CSV Columns (${activeMeta.columns.length})`}
            </summary>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activeMeta.columns.map((col, idx) => (
                <span
                  key={`${idx}-${col}`}
                  className="rounded-md border px-2 py-0.5 font-mono text-[11px]"
                  style={{
                    borderColor: "var(--line)",
                    background: "var(--page)",
                  }}
                >
                  {col}
                </span>
              ))}
            </div>
          </details>

          {/* Content */}
          {sliceError ? (
            <div
              className="rounded-xl border p-4 text-sm space-y-2"
              style={{ borderColor: "var(--line)", background: "var(--page)" }}
            >
              <p>
                {hi
                  ? "चयनित CSV फ़ाइल पढ़ी नहीं जा सकी।"
                  : "Could not load the selected CSV dataset."}
              </p>
              <button
                type="button"
                onClick={() => setReloadTick((v) => v + 1)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                style={{ background: "var(--teal)" }}
              >
                {hi ? "पुनः प्रयास करें" : "Retry"}
              </button>
            </div>
          ) : loadingSlice && !slice ? (
            <CardSkeleton lines={8} />
          ) : slice ? (
            <div
              className={`space-y-4 transition-opacity ${
                loadingSlice ? "opacity-60" : "opacity-100"
              }`}
            >
              {viewMode === "csv" ? (
                <div
                  className="overflow-x-auto rounded-xl border"
                  style={{
                    borderColor: "var(--line)",
                    background: "var(--page)",
                  }}
                >
                  <pre className="p-4 font-mono text-xs leading-6 whitespace-pre">
                    {slice.rawCsv || (hi ? "कोई डेटा नहीं" : "No CSV rows")}
                  </pre>
                </div>
              ) : (
                <div
                  className="overflow-x-auto rounded-xl border"
                  style={{ borderColor: "var(--line)" }}
                >
                  <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr
                        className="border-b"
                        style={{
                          borderColor: "var(--line)",
                          background: "var(--page)",
                          color: "var(--muted)",
                        }}
                      >
                        <th
                          scope="col"
                          className="sticky left-0 z-10 px-3 py-2.5 font-semibold border-r"
                          style={{
                            borderColor: "var(--line)",
                            background: "var(--page)",
                          }}
                        >
                          #
                        </th>
                        {slice.headers.map((header, colIdx) => (
                          <th
                            key={`${colIdx}-${header}`}
                            scope="col"
                            className="whitespace-nowrap px-3 py-2.5 font-semibold"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {slice.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, slice.headers.length + 1)}
                            className="px-4 py-8 text-center font-sans text-sm"
                            style={{ color: "var(--muted)" }}
                          >
                            {hi
                              ? "फ़िल्टर से मेल खाने वाली कोई CSV पंक्ति नहीं मिली।"
                              : "No CSV rows match your filter."}
                          </td>
                        </tr>
                      ) : (
                        slice.rows.map((row, rIdx) => {
                          const rowNumber =
                            (slice.page - 1) * slice.limit + rIdx + 1;
                          return (
                            <tr
                              key={rowNumber}
                              className="border-b last:border-b-0"
                              style={{ borderColor: "var(--line)" }}
                            >
                              <td
                                className="sticky left-0 px-3 py-2 border-r"
                                style={{
                                  borderColor: "var(--line)",
                                  background: "var(--panel)",
                                  color: "var(--muted)",
                                }}
                              >
                                {rowNumber}
                              </td>
                              {slice.headers.map((_, cIdx) => {
                                const val = row[cIdx] ?? "";
                                return (
                                  <td
                                    key={cIdx}
                                    className="whitespace-pre px-3 py-2"
                                  >
                                    {val === "" ? (
                                      <span
                                        style={{
                                          color: "var(--muted)",
                                          opacity: 0.45,
                                        }}
                                      >
                                        —
                                      </span>
                                    ) : (
                                      val
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                <span style={{ color: "var(--muted)" }}>
                  {hi
                    ? `पेज ${slice.page} / ${slice.totalPages}`
                    : `Page ${slice.page} of ${slice.totalPages}`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPage(1)}
                    disabled={slice.page <= 1 || loadingSlice}
                    aria-label="First page"
                    className="grid min-h-[36px] min-w-[36px] place-items-center rounded-lg border disabled:opacity-40"
                    style={{ borderColor: "var(--line)" }}
                  >
                    <ChevronsLeft size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={slice.page <= 1 || loadingSlice}
                    aria-label="Previous page"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 font-semibold disabled:opacity-40"
                    style={{ borderColor: "var(--line)" }}
                  >
                    <ChevronLeft size={14} />
                    {hi ? "पिछला" : "Prev"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPage((p) => Math.min(slice.totalPages, p + 1))
                    }
                    disabled={slice.page >= slice.totalPages || loadingSlice}
                    aria-label="Next page"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 font-semibold disabled:opacity-40"
                    style={{ borderColor: "var(--line)" }}
                  >
                    {hi ? "अगला" : "Next"}
                    <ChevronRight size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage(slice.totalPages)}
                    disabled={slice.page >= slice.totalPages || loadingSlice}
                    aria-label="Last page"
                    className="grid min-h-[36px] min-w-[36px] place-items-center rounded-lg border disabled:opacity-40"
                    style={{ borderColor: "var(--line)" }}
                  >
                    <ChevronsRight size={15} />
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
