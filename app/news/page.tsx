"use client";

import { ExternalLink, Newspaper, RefreshCw } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { CardSkeleton } from "../../components/ui/cards";

export default function NewsPage() {
  const {language, setLanguage, t, news: items, newsStatus, refreshNews} = useSaansPlan();
  const loading = newsStatus === "loading";
  const offlineError = newsStatus === "unavailable" ? t.dashboard.newsOffline : null;
  return (
    <div className="space-y-6">
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-5"
        style={{ background: "var(--panel)", borderColor: "var(--line)" }}
      >
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Newspaper size={22} style={{ color: "var(--teal)" }} />
          {t.news.title}
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLanguage(language === "en" ? "hi" : "en")}
            className="min-h-[40px] rounded-xl border px-3 text-xs font-semibold"
            style={{ borderColor: "var(--line)" }}
          >
            {language === "en" ? "Switch to हिन्दी" : "Switch to English"}
          </button>
          <button
            type="button"
            onClick={refreshNews}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-white"
            style={{ background: "var(--teal)" }}
          >
            <RefreshCw size={14} />
            {t.news.refresh}
          </button>
        </div>
      </section>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={4} />
        </div>
      ) : offlineError ? (
        <div
          className="rounded-2xl border p-6 text-sm"
          style={{
            background: "var(--panel)",
            borderColor: "var(--line)",
            color: "var(--muted)",
          }}
        >
          {offlineError}
        </div>
      ) : items.length === 0 ? (
        <div
          className="rounded-2xl border p-6 text-sm"
          style={{
            background: "var(--panel)",
            borderColor: "var(--line)",
            color: "var(--muted)",
          }}
        >
          No air-quality news items available right now.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item) => (
            <article
              key={item.url}
              className="rounded-2xl border p-5 flex flex-col justify-between gap-3"
              style={{ background: "var(--panel)", borderColor: "var(--line)" }}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span
                    className="rounded-full border px-2.5 py-0.5 font-semibold"
                    style={{ borderColor: "var(--line)", color: "var(--teal)" }}
                  >
                    {item.tag}
                  </span>
                  <span style={{ color: "var(--muted)" }}>
                    {item.source} · {new Date(item.published_at).toLocaleString(language, {timeZone:"Asia/Kolkata", dateStyle:"medium", timeStyle:"short"})} IST
                  </span>
                </div>
                <h2 className="text-base font-bold">{item.title}</h2>

              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold no-underline"
                style={{ color: "var(--teal)" }}
              >
                {t.news.open_source} <ExternalLink size={13} />
              </a>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
