import { useSaansPlan } from "../../context/saansplan-context";
import { istHourKey } from "../../lib/ist-hour";

export function HourlyReadings() {
  const {
    locations,
    forecastData,
    language,
    selectedLocation,
    setCalendarHour,
    dataGeneratedAt,
  } = useSaansPlan();
  const hi = language === "hi";
  const format = (time: string) =>
    new Date(time).toLocaleString(language, {
      timeZone: "Asia/Kolkata",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  const stamp = Date.parse(dataGeneratedAt ?? "");
  const upcoming = selectedLocation?.pm25_hourly_indicative
    ?.filter((p) => Date.parse(p.time) > stamp && p.pm25 != null)
    .slice(0, 6);
  const archive = forecastData?.archive;
  const hasHourly = locations.some(
    (l) =>
      l.current_air ||
      l.hourly_aqi_unverified ||
      l.weather_hourly?.some((w) =>
        Object.entries(w).some(
          ([k, v]) => k !== "time" && typeof v === "number",
        ),
      ),
  );
  const legacy = locations.some((l) => l.hourly_aqi_unverified);
  const daily = locations.filter(
    (l) =>
      l.daily_observation &&
      (l.daily_observation.pm25 != null || l.daily_observation.aqi != null),
  );
  return (
    <section className="surface space-y-3">
      <h2>{hi ? "प्रति घंटे की रीडिंग" : "Hourly readings"}</h2>
      {(!archive || hasHourly) && (
        <p>
          {locations.find((l) => l.air_source)?.air_source ??
            (hi ? "डेटा अनुपलब्ध" : "Data unavailable")}
        </p>
      )}
      {archive && !hasHourly ? (
        <p>
          {hi
            ? "चयनित घंटे के लिए स्टेशन रीडिंग उपलब्ध नहीं है।"
            : "No station reading is recorded for this hour."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="hourly-table">
            <thead>
              <tr>
                <th>{hi ? "स्थान" : "Location"}</th>
                <th>{hi ? "समय" : "Time"} (IST)</th>
                <th>
                  {legacy
                    ? hi
                      ? "प्रति घंटे AQI (अपुष्ट)"
                      : "Hourly AQI (unverified)"
                    : "PM2.5 (µg/m³)"}
                </th>
                <th>{hi ? "तापमान" : "Temp."} (°C)</th>
              </tr>
            </thead>
            <tbody>
              {locations.map((loc) => {
                const wx = loc.weather_hourly?.[0];
                const time =
                  loc.current_air?.time ??
                  loc.hourly_aqi_unverified?.time ??
                  wx?.time;
                return (
                  <tr key={loc.id}>
                    <th scope="row">{loc.name}</th>
                    <td>{time ? format(time) : "—"}</td>
                    <td>
                      {(legacy
                        ? loc.hourly_aqi_unverified?.value
                        : loc.current_air?.pm25) ?? "—"}
                    </td>
                    <td>{wx?.temperature_c?.toFixed(1) ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {daily.length > 0 && (
        <div className="overflow-x-auto">
          <h3>
            {hi ? "पूरे दिन की दर्ज रीडिंग" : "Full-day observations"} ·{" "}
            {daily[0].daily_observation?.date}
          </h3>
          <table className="hourly-table">
            <thead>
              <tr>
                <th>{hi ? "स्थान" : "Location"}</th>
                <th>AQI</th>
                <th>PM2.5 (µg/m³)</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((l) => (
                <tr key={l.id}>
                  <th scope="row">{l.name}</th>
                  <td>{l.daily_observation?.aqi ?? "—"}</td>
                  <td>{l.daily_observation?.pm25?.toFixed(1) ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {upcoming && upcoming.length > 0 && (
        <div>
          <h3>
            {hi ? "आगामी PM2.5 अनुमान" : "Upcoming PM2.5 estimates"} ·{" "}
            {selectedLocation?.name}
          </h3>
          <div className="hourly-outlook">
            {upcoming.map((p) => (
              <button
                key={p.time}
                onClick={() => setCalendarHour(istHourKey(Date.parse(p.time)))}
              >
                {format(p.time)} IST
                <br />
                <strong>{p.pm25} µg/m³</strong>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
