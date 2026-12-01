"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Bell,
  CalendarClock,
  ChartNoAxesCombined,
  ChevronDown,
  CloudSun,
  FileSpreadsheet,
  Languages,
  LayoutDashboard,
  Map,
  MapPin,
  Moon,
  Newspaper,
  ShieldCheck,
  Sun,
  Wind,
} from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { LocalityPickerModal, LocationPromptBanner } from "./location-picker";
import { AskSaansPlanDrawer } from "./chat-drawer";

import { istHourKey } from "../../lib/ist-hour";

function DelhiClock({ language }: { language: string }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, []);
  const { calendarHour, setCalendarHour } = useSaansPlan();
  const key = calendarHour || (now ? istHourKey(now.getTime()) : "");
  const hi = language === "hi";
  return <div className="calendar-controls">
    <label>{hi ? "तारीख" : "Date"} <input type="date" value={key.slice(0,10)}
      onChange={e => e.target.value && setCalendarHour(e.target.value + "T" + key.slice(-2))}/></label>
    <label>{hi ? "समय" : "Hour"} (IST) <select value={key.slice(11)} onChange={e => setCalendarHour(key.slice(0,11) + e.target.value)}>
      {Array.from({length:24}, (_, i) => String(i).padStart(2,"0")).map(h => <option key={h} value={h}>{h}:00</option>)}
    </select></label>
    <button type="button" aria-pressed={!calendarHour} onClick={() => setCalendarHour("")}>{hi ? "अभी" : "Live"}</button>
  </div>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const {
    calendarHour, selectedLocation,
    language,
    setLanguage,
    toggleTheme,
    feedStatus,
    news,
    newsStatus,
    nearestNotice,
    setPickerOpen,
    t,
  } = useSaansPlan();
  const items = [
    { href: "/", label: t.nav.overview, icon: LayoutDashboard },
    { href: "/map", label: t.nav.map, icon: Map },
    { href: "/weather", label: t.nav.weather, icon: CloudSun },
    { href: "/forecast", label: t.nav.forecast, icon: ChartNoAxesCombined },
    {
      href: "/datasets",
      label: language === "hi" ? "डेटासेट (CSV)" : "Datasets (CSV)",
      icon: FileSpreadsheet,
    },
    { href: "/routine", label: t.nav.routine, icon: CalendarClock },
    { href: "/alerts", label: t.nav.alerts, icon: Bell },
    { href: "/trust", label: t.nav.trust, icon: ShieldCheck },
    { href: "/news", label: t.nav.news, icon: Newspaper },
  ];
  const links = items.map(({ href, label, icon: Icon }) => (
    <Link
      href={href}
      key={href}
      aria-current={path === href ? "page" : undefined}
    >
      <Icon size={18} />
      {label}
    </Link>
  ));
  return (
    <div className="air-shell">
      <header className="air-top">
        <Link href="/" className="air-brand">
          <span>
            <Wind size={24} />
          </span>
          SaansPlan
        </Link>
        <div className="air-tools">
          <button
            className="station-switch"
            title={t.common.change_area}
            onClick={() => setPickerOpen(true)}
          >
            <MapPin size={16} />
            <span>{selectedLocation?.name ?? t.common.change_area}</span>
            <ChevronDown size={14} />
          </button>
          <span className="tools-rule" />
          <button
            aria-label="Toggle language"
            onClick={() => setLanguage(language === "en" ? "hi" : "en")}
          >
            <Languages size={16} />
            {language === "en" ? "EN" : "हि"}
          </button>
          <button aria-label="Toggle light or dark theme" onClick={toggleTheme}>
            <Moon className="theme-moon" size={18} />
            <Sun className="theme-sun" size={18} />
          </button>
        </div>
      </header>
      <aside className="air-rail">
        <nav aria-label="Primary navigation">
          <p>{t.dashboard.explore}</p>
          {links.slice(0, 5)}
          <p>{t.dashboard.personal}</p>
          {links.slice(5)}
        </nav>
        <Link className="rail-status" href="/trust">
          <Activity size={16} />
          <span>{calendarHour && feedStatus === "available" ? (language === "hi" ? "चयनित घंटे का डेटा" : "Selected hour data") : t.live[feedStatus]}</span>
          <ArrowUpRight size={14} />
        </Link>
      </aside>
      <main className="air-main">
        <div className="air-meta">
          <span>
            <span className="region-dot" />
            {language === "hi" ? "दिल्ली" : "Delhi"}
          </span>
          <span className="meta-line" />
          <DelhiClock language={language} />
        </div>
        {nearestNotice && (
          <p className="air-notice" role="status">
            {nearestNotice}
          </p>
        )}
        {path !== "/news" && (
          <div className="live-headline">
            <Link href="/news">
              <Newspaper size={15} />
              {t.news.title}
            </Link>
            {news[0] ? (
              <a href={news[0].url} target="_blank" rel="noreferrer">
                {news[0].title} · {news[0].source}
              </a>
            ) : (
              <span>
                {newsStatus === "loading"
                  ? t.live.loadingNews
                  : t.dashboard.newsOffline}
              </span>
            )}
          </div>
        )}
        <div key={calendarHour + (path === "/map" ? "" : selectedLocation?.id)}>{children}</div>
        <LocationPromptBanner />
        <footer className="air-footer">
          <a href="https://open-meteo.com/">Open-Meteo</a> ·{" "}
          <a href="https://atmosphere.copernicus.eu/">
            Copernicus Atmosphere Monitoring Service (CAMS)
          </a>{" "}
          · Google News RSS
        </footer>
      </main>
      <nav
        className="air-mobile"
        aria-label="Mobile navigation"
        style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}
      >
        {links}
      </nav>
      <LocalityPickerModal />
      <AskSaansPlanDrawer key={calendarHour} />
    </div>
  );
}
