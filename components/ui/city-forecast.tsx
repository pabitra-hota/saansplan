"use client";
import { useSaansPlan } from "../../context/saansplan-context";
import type { CityForecast, CityEvaluation } from "../../lib/city-model";

export function CityForecastPanel({ forecast: f }: { forecast: CityForecast }) {
  const { language } = useSaansPlan();
  const hi = language === "hi";
  const day = (date: string) =>
    new Date(date.slice(0, 10) + "T12:00:00+05:30").toLocaleDateString(
      language,
      { dateStyle: "medium", timeZone: "Asia/Kolkata" },
    );
  return (
    <section className="surface space-y-5">
      <p className="text-xs font-semibold uppercase tracking-wider">
        {f.mode === "live_model"
          ? hi
            ? "मॉडल पूर्वानुमान"
            : "Model forecast"
          : hi
            ? "ऐतिहासिक पूर्वानुमान"
            : "Historical replay"}{" "}
        · {day(f.target_date)}
      </p>
      <h1 className="text-3xl font-semibold">
        {hi ? "दिल्ली शहर का पूर्वानुमान" : "Delhi city forecast"}
      </h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["aqi", "pm25"] as const).map((metric) => {
          const v = f[metric];
          return (
            <div
              key={metric}
              className="rounded-xl border p-4"
              style={{ borderColor: "var(--line)" }}
            >
              <h2 className="font-semibold">
                {metric === "aqi" ? "AQI" : "PM2.5"}
              </h2>
              <p className="my-1 text-3xl font-bold">
                {v.point} <span className="text-sm">{v.unit}</span>
              </p>
              <p>
                {v.category} · {v.confidence} {hi ? "भरोसा" : "confidence"}
              </p>
              <p className="mt-2 text-sm">
                {hi ? "90% पूर्वानुमान अंतराल" : "90% prediction interval"} ·{" "}
                {v.lower}–{v.upper}
              </p>
            </div>
          );
        })}
      </div>
      {f.drivers?.available && (
        <div>
          <h2 className="font-semibold">
            {hi ? "AQI अनुमान के कारण" : "What drives the AQI estimate"}
          </h2>
          {f.drivers.sentences?.map((s) => (
            <p key={s} className="mt-1 text-sm">
              {s}
            </p>
          ))}
        </div>
      )}
      <p className="text-sm">
        {f.model.algorithm} · {f.interval}
      </p>
      <p className="text-xs">
        {hi ? "अंतिम अवलोकन" : "Latest observation"} ·{" "}
        {f.last_observation_time ? day(f.last_observation_time) : "—"} ·{" "}
        {f.weather_source}
      </p>
      {f.warnings.map((w) => (
        <p key={w} className="text-xs">
          {w}
        </p>
      ))}
    </section>
  );
}

export function CityScorecard({
  evaluation: e,
}: {
  evaluation: CityEvaluation;
}) {
  const { t, feedback } = useSaansPlan();
  return (
    <section className="surface space-y-4">
      <h1 className="text-2xl font-semibold">{t.trust.title}</h1>
      <p>
        Delhi city · Held-out next-day forecasts · {e.test_period.from} –{" "}
        {e.test_period.to}
      </p>
      {(["aqi", "pm25"] as const).map((key) => (
        <div className="overflow-x-auto" key={key}>
          <h2 className="text-lg font-semibold">
            {key === "aqi" ? "AQI" : "PM2.5 (µg/m³)"}
          </h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {["Model", "MAE", "RMSE", "Days"].map((h) => (
                  <th key={h} className="py-2">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["lightgbm", "persistence", "cams_raw"] as const).map((k) => (
                <tr key={k}>
                  <th className="py-1 font-medium">
                    {
                      {
                        lightgbm: "SaansPlan",
                        persistence: "Persistence",
                        cams_raw: "CAMS",
                      }[k]
                    }
                  </th>
                  <td>{e.models[key][k].mae}</td>
                  <td>{e.models[key][k].rmse}</td>
                  <td>{e.models[key][k].sample_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs">
            90% interval coverage ·{" "}
            {(100 * e.interval_coverage[key].empirical).toFixed(1)}%
          </p>
        </div>
      ))}
      <p className="text-xs">
        {t.common.feedback_note} · {t.common.yes} {feedback.yes} · {t.common.no}{" "}
        {feedback.no}
      </p>
    </section>
  );
}
