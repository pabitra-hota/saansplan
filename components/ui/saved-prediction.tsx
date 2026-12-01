import { useSaansPlan } from "../../context/saansplan-context";

export function SavedPrediction() {
  const { forecastData, language } = useSaansPlan();
  const f = forecastData?.saved_prediction;
  if (!f) return null;
  const hi = language === "hi";
  return (
    <section className="surface space-y-2">
      <h2>
        {hi
          ? "दिल्ली का संग्रहीत मॉडल पूर्वानुमान"
          : "Archived Delhi city prediction"}
      </h2>
      <p>
        {hi ? "जारी" : "Issued"} {f.issue_date} · 18:00 IST ·{" "}
        {hi ? "पूर्वानुमान की तारीख" : "Forecast for"} {f.target_date}
      </p>
      <p>
        AQI <strong>{f.aqi?.toFixed(1) ?? "—"}</strong> · PM2.5{" "}
        <strong>{f.pm25?.toFixed(1) ?? "—"} µg/m³</strong>
      </p>
    </section>
  );
}
