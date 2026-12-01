"use client";

import { SavedPrediction } from "../components/ui/saved-prediction";
import { HourlyReadings } from "../components/ui/hourly-readings";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CheckCircle2,
  Droplets,
  Footprints,
  GraduationCap,
  MapPin,
  Newspaper,
  ShieldCheck,
  Sunrise,
  Thermometer,
  ThumbsDown,
  ThumbsUp,
  Umbrella,
  Wind,
} from "lucide-react";
import { useSaansPlan } from "../context/saansplan-context";
import { CityForecastPanel } from "../components/ui/city-forecast";
import { tomorrowSlot } from "../lib/ist-hour";
import { pm25Category } from "../lib/air-quality";
import { CardSkeleton, CategoryPill } from "../components/ui/cards";

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const localHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  hourCycle: "h23",
});

export default function OverviewPage() {
  const {
    selectedLocation: loc,
    cityForecast, cityEvaluation, modelLoading,
    loadingForecast,
    dataGeneratedAt, calendarHour,
    routine,
    language,
    news,
    newsStatus,
    feedback,
    recordFeedback,
    refreshAll,
    t,
  } = useSaansPlan();
  if (loadingForecast || !loc)
    return cityForecast ? (
      <CityForecastPanel forecast={cityForecast} />
    ) : loadingForecast ? (
      <CardSkeleton lines={5} />
    ) : (
      <section className="surface">
        <p>{t.common.not_available}</p>
        <button onClick={() => void refreshAll()}>
          {language === "hi" ? "फिर प्रयास करें" : "Retry forecast"}
        </button>
      </section>
    );

  const d = t.dashboard;
  const forecast = loc.forecast;
  const today = forecast?.today_observed_mean ?? loc.today;
  const median = forecast?.tomorrow_p50 ?? loc.tomorrow;
  const low = forecast?.tomorrow_p10;
  const high = forecast?.tomorrow_p90;
  const category = pm25Category(median);
  const upper = pm25Category(high);
  const translate = (value?: string | null) =>
    t.categories[value as keyof typeof t.categories] ?? t.common.not_available;
  const stamp = Date.parse(
    dataGeneratedAt ?? loc.weather_hourly?.[0]?.time ?? "",
  );
  const weather = loc.weather_hourly?.[0];
  const currentView = median == null;
  const cityEstimate = cityForecast;
  const currentAir = loc.current_air;
  const evening = loc.weather_hourly?.find(
    (hour) =>
      Number.isFinite(stamp) &&
      localDate.format(new Date(hour.time)) === localDate.format(stamp) &&
      localHour.format(new Date(hour.time)) === "21",
  );
  const metrics = [
    {
      label: d.temp,
      value: weather?.temperature_c,
      unit: "°C",
      icon: Thermometer,
      color: "sun",
    },
    {
      label: d.wind,
      value: weather?.wind_speed_kmh,
      unit: "km/h",
      icon: Wind,
      color: "mint",
    },
    {
      label: d.humidity,
      value: weather?.humidity_pct,
      unit: "%",
      icon: Droplets,
      color: "blue",
    },
    {
      label: d.rain,
      value: weather?.rainfall_mm,
      unit: "mm",
      icon: Umbrella,
      color: "lilac",
    },
  ];
  const freshness = loc.data_freshness;
  const routineDefaults = {
    "School run": d.school,
    "Office commute": d.office,
    "Evening walk": d.walk,
  };
  return (
    <div className="briefing">
      <div className="brief-heading">
        <h1>{d.title}</h1>
        <p>{d.description}</p>
      </div>
      <HourlyReadings />
      {!cityForecast && <SavedPrediction />}
      {cityEvaluation && (
        <section className="surface">
          <h2 className="font-semibold">{language === "hi" ? "पिछले पूर्वानुमानों की जाँच" : "Historical forecast test"}</h2>
          <p>{cityEvaluation.test_period.from} – {cityEvaluation.test_period.to} · {cityEvaluation.models.pm25.lightgbm.sample_count} {language === "hi" ? "PM2.5 पूर्वानुमान" : "PM2.5 predictions checked against observations"}</p>
          <p>{language === "hi" ? "औसत निरपेक्ष त्रुटि" : "Mean absolute error"} · <strong>{cityEvaluation.models.pm25.lightgbm.mae.toFixed(1)} µg/m³</strong></p>
          <Link href="/trust">{language === "hi" ? "परीक्षण के परिणाम देखें" : "View test results"} ↗</Link>
        </section>
      )}
      <div className="brief-grid">
        <section className="forecast-art">
          <div className="forecast-copy">
            <div className="art-label">
              <Sunrise size={17} />
              {cityEstimate
                ? cityEstimate.mode === "historical_replay"
                  ? (language === "hi" ? "ऐतिहासिक पूर्वानुमान" : "Historical replay")
                  : (language === "hi" ? "दिल्ली शहर का AI पूर्वानुमान" : "Delhi city AI forecast")
                : currentView ? (calendarHour ? (language === "hi" ? "चयनित घंटे की हवा" : "Air at selected hour") : t.live.airNow) : d.forecast}
            </div>
            {cityEstimate ? (
              <dl className="city-predictions">
                <div>
                  <dt>{language === "hi" ? "अनुमानित PM2.5" : "Predicted PM2.5"}</dt>
                  <dd>{cityEstimate.pm25.point} <small>{cityEstimate.pm25.unit}</small></dd>
                </div>
                <div>
                  <dt>{language === "hi" ? "अनुमानित AQI" : "Predicted AQI"}</dt>
                  <dd>{cityEstimate.aqi.point}</dd>
                </div>
              </dl>
            ) : (
              <div className="reading-number">
                {currentView ? (currentAir?.pm25 ?? loc.hourly_aqi_unverified?.value ?? loc.daily_observation?.pm25?.toFixed(1) ?? "—") : median} <span>{currentView && loc.hourly_aqi_unverified ? "Hourly AQI (unverified)" : currentView && !currentAir && loc.daily_observation?.pm25 != null ? "µg/m³ · Full-day PM2.5" : "µg/m³ PM2.5"}</span>
              </div>
            )}
            <h2>{cityEstimate ? (language === "hi" ? "पूर्वानुमान की तारीख · " : "Forecast for ") + cityEstimate.target_date : currentView ? loc.name : translate(category) + d.expected}</h2>
            {currentView && (
              <p>
                {currentAir
                  ? loc.name + " · " + (currentAir.pm25 != null ? currentAir.pm25 + " µg/m³ · " : "") + (loc.air_source ?? t.live.estimate) +
                    " · " +
                    new Date(currentAir.time).toLocaleTimeString(language, {
                      timeZone: "Asia/Kolkata",
                      hour: "2-digit",
                      minute: "2-digit",
                    }) +
                    " IST"
                  : t.common.not_available}
              </p>
            )}
            {!cityEstimate && upper !== "Unavailable" &&
              upper !== category &&
              high != null &&
              median != null &&
              high > median && (
                <p>
                  {translate(upper)}
                  {d.possible}
                </p>
              )}
          </div>
          <div className="forecast-glass">
            {cityEstimate || currentView ? (
              <div>
                <small>{language === "hi" ? "दिल्ली शहर" : "Delhi city"} · {cityForecast?.mode === "historical_replay" ? "Historical replay" : d.forecast} {cityForecast?.target_date}</small>
                <strong>{cityForecast ? "PM2.5 " + cityForecast.pm25.lower + "–" + cityForecast.pm25.upper + " µg/m³ (" + (language === "hi" ? "90% पूर्वानुमान अंतराल" : "90% prediction interval") + ")" : modelLoading ? t.common.loading : t.common.not_available}</strong>
              </div>
            ) : (
              <>
                <div>
                  <small>{d.likely}</small>
                  <strong>
                    {low != null && high != null
                      ? low + "–" + high + " µg/m³"
                      : t.common.not_available}
                  </strong>
                  {low != null && high != null && median != null && (
                    <div className="interval" aria-hidden="true">
                      <i
                        style={{
                          left:
                            Math.max(
                              0,
                              Math.min(
                                100,
                                ((median - low) / (high - low || 1)) * 100,
                              ),
                            ) + "%",
                        }}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <small>{t.common.confidence}</small>
                  <strong>
                    <ShieldCheck size={15} />
                    {translate(forecast?.confidence_text)}
                  </strong>
                </div>
              </>
            )}
            <Link href="/forecast">
              {d.details}
              <ArrowUpRight size={15} />
            </Link>
          </div>
        </section>
        <section className="surface weather-panel">
          <div className="section-line">
            <h2>{d.weather}</h2>
            <Link aria-label={t.nav.weather} href="/weather">
              <ArrowUpRight size={18} />
            </Link>
          </div>
          <div className="weather-location">
            <MapPin size={13} />
            {loc.name}
            {weather && (
              <>
                {" "}
                ·{" "}
                {new Intl.DateTimeFormat(language, {
                  timeZone: "Asia/Kolkata",
                  hour: "2-digit",
                  minute: "2-digit",
                  hourCycle: "h23",
                }).format(new Date(weather.time))}{" "}
                IST
              </>
            )}
          </div>
          <div className="weather-metrics">
            {metrics.map(({ label, value, unit, icon: Icon, color }) => (
              <div key={label}>
                <div className="metric-label">
                  <i className={"icon-tile " + color}>
                    <Icon size={16} />
                  </i>
                  {label}
                </div>
                <strong>
                  {value ?? "—"} <small>{value != null && unit}</small>
                </strong>
              </div>
            ))}
          </div>
          <div className="weather-bottom">
            <Wind size={15} />
            {t.overview.air_clearing_tonight}
            <b>{translate(evening?.ventilation_class)}</b>
          </div>
        </section>
      </div>
      <section>
        <div className="section-line section-title">
          <h2>{d.routineTitle}</h2>
          <Link href="/routine">
            {d.edit}
            <ArrowRight size={14} />
          </Link>
        </div>
        <div className="routine-tiles">
          {routine.map((item, index) => {
            const match = tomorrowSlot(loc.pm25_hourly_indicative, item.time, stamp);
            const cat = pm25Category(match?.pm25);
            const Icon =
              item.label === "School run"
                ? GraduationCap
                : item.label === "Office commute"
                  ? BriefcaseBusiness
                  : item.label === "Evening walk"
                    ? Footprints
                    : Sunrise;
            return (
              <article className="surface routine-tile" key={index}>
                <div className="routine-meta">
                  <i
                    className={
                      "icon-tile " + ["lilac", "blue", "sun"][index % 3]
                    }
                  >
                    <Icon size={19} />
                  </i>
                  <time>{item.time} IST</time>
                </div>
                <h3>
                  {routineDefaults[
                    item.label as keyof typeof routineDefaults
                  ] ?? item.label}
                </h3>
                {loc.air_source && match?.pm25 != null ? (
                  <span className="text-xs font-semibold">
                    CAMS · {match.pm25} µg/m³
                  </span>
                ) : (
                  <CategoryPill category={cat} label={translate(cat)} />
                )}
              </article>
            );
          })}
        </div>
        {!routine.length && <p>{d.empty}</p>}
      </section>
      <div className="brief-grid lower-grid">
        <section className="surface">
          <div className="section-line">
            <h2>{d.comparison}</h2>
            <Link href="/map">
              {t.nav.map}
              <ArrowUpRight size={14} />
            </Link>
          </div>
          {[
            {
              label: loc.air_source ? t.live.mean : t.common.today,
              value: today,
            },
            { label: cityEstimate ? "Delhi · " + cityEstimate.target_date : t.common.tomorrow, value: cityEstimate?.pm25.point ?? median },
          ].map(({ label, value }) => (
            <div className="compare-row" key={label}>
              <span>{label}</span>
              <div>
                <i
                  style={{
                    width:
                      ((value ?? 0) / Math.max(today ?? 0, median ?? cityEstimate?.pm25.point ?? 0, 1)) *
                        100 +
                      "%",
                  }}
                />
              </div>
              <b>{value ?? "—"} µg/m³</b>
            </div>
          ))}
          <p className="fresh-note">
            <CheckCircle2 size={14} />
            {loc.air_source ??
              (freshness?.status === "fresh"
                ? d.fresh
                : freshness?.status === "stale_using_backup"
                  ? d.late +
                    " · " +
                    (freshness.backup_station_id ?? t.common.not_available)
                  : t.common.not_available)}
          </p>
        </section>
        <section className="surface">
          <div className="section-line">
            <h2>{t.overview.latest_news}</h2>
            <Link href="/news" aria-label={t.nav.news}>
              <ArrowUpRight size={16} />
            </Link>
          </div>
          {news.length ? (
            news.slice(0, 3).map((item) => (
              <a
                className="headline"
                key={item.url}
                href={item.url}
                target="_blank"
                rel="noreferrer"
              >
                {item.title} · {item.source}
              </a>
            ))
          ) : (
            <p className="empty-news">
              <Newspaper size={21} />
              {newsStatus === "loading" ? t.live.loadingNews : d.newsOffline}
            </p>
          )}
        </section>
      </div>
      <div className="feedback-row">
        <strong>{t.common.was_this_right}</strong>
        {(["yes", "no"] as const).map((vote) => (
          <button key={vote} onClick={() => recordFeedback(vote)}>
            {vote === "yes" ? <ThumbsUp size={14} /> : <ThumbsDown size={14} />}{" "}
            {t.common[vote]} ({feedback[vote]})
          </button>
        ))}
        <small>{t.common.feedback_note}</small>
      </div>
    </div>
  );
}
