import ventilationConfig from "../config/ventilation.json";

export type VentilationClass = "Poor" | "Fair" | "Good" | "Unavailable";
export type AqiCategory =
  | "Good"
  | "Satisfactory"
  | "Moderate"
  | "Poor"
  | "Very Poor"
  | "Severe"
  | "Unavailable";

export type AlertStatus = "likely" | "possible" | "unlikely" | "unavailable";

export interface VentilationConfig {
  poor_below: number;
  fair_upper: number;
}

export const DEFAULT_VENTILATION_CONFIG: VentilationConfig = {
  poor_below: ventilationConfig.poor_below,
  fair_upper: ventilationConfig.fair_upper,
};

/**
 * Ventilation coefficient = boundary-layer height (m) * wind speed (m/s).
 * Wind speed in km/h is converted to m/s by dividing by 3.6.
 */
export function computeVentilationCoefficient(
  boundaryLayerHeightM: number | null | undefined,
  windSpeedKmh: number | null | undefined,
): number | null {
  if (
    boundaryLayerHeightM == null ||
    windSpeedKmh == null ||
    !Number.isFinite(boundaryLayerHeightM) ||
    !Number.isFinite(windSpeedKmh) ||
    boundaryLayerHeightM < 0 ||
    windSpeedKmh < 0
  ) {
    return null;
  }
  const windMs = windSpeedKmh / 3.6;
  return Math.round(boundaryLayerHeightM * windMs);
}

export function classifyVentilation(
  ventilationM2s: number | null | undefined,
  config: VentilationConfig = DEFAULT_VENTILATION_CONFIG,
): VentilationClass {
  if (
    ventilationM2s == null ||
    !Number.isFinite(ventilationM2s) ||
    ventilationM2s < 0
  ) {
    return "Unavailable";
  }
  if (ventilationM2s < config.poor_below) return "Poor";
  if (ventilationM2s <= config.fair_upper) return "Fair";
  return "Good";
}

/**
 * Meteorological wind direction is where wind comes FROM.
 * Map arrow points where wind is blowing TO: (direction + 180) % 360.
 */
export function windArrowRotation(
  windDirectionDeg: number | null | undefined,
): number | null {
  if (windDirectionDeg == null || !Number.isFinite(windDirectionDeg)) {
    return null;
  }
  return (((windDirectionDeg + 180) % 360) + 360) % 360;
}

export function compassLabel(deg: number | null | undefined): string {
  if (deg == null || !Number.isFinite(deg)) return "—";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

/**
 * Indian CPCB PM2.5 24-hour breakpoints -> AQI sub-index.
 * 0-30 -> 0-50 (Good)
 * 30-60 -> 51-100 (Satisfactory)
 * 60-90 -> 101-200 (Moderate)
 * 90-120 -> 201-300 (Poor)
 * 120-250 -> 301-400 (Very Poor)
 * >250 -> 401-500 (Severe)
 */
export function pm25ToAqiSubindex(
  pm25: number | null | undefined,
): number | null {
  if (pm25 == null || !Number.isFinite(pm25) || pm25 < 0) return null;
  const breakpoints: Array<[number, number, number, number]> = [
    [0, 30, 0, 50],
    [30, 60, 51, 100],
    [60, 90, 101, 200],
    [90, 120, 201, 300],
    [120, 250, 301, 400],
    [250, 500, 401, 500],
  ];
  for (const [bLow, bHigh, iLow, iHigh] of breakpoints) {
    if (pm25 <= bHigh) {
      if (bHigh === bLow) return iLow;
      return Math.round(
        ((iHigh - iLow) / (bHigh - bLow)) * (pm25 - bLow) + iLow,
      );
    }
  }
  return 500;
}

export function pm25Category(
  pm25: number | null | undefined,
): AqiCategory {
  if (pm25 == null || !Number.isFinite(pm25) || pm25 < 0) {
    return "Unavailable";
  }
  if (pm25 <= 30) return "Good";
  if (pm25 <= 60) return "Satisfactory";
  if (pm25 <= 90) return "Moderate";
  if (pm25 <= 120) return "Poor";
  if (pm25 <= 250) return "Very Poor";
  return "Severe";
}

export function categoryBadgeStyle(category: string): {
  bg: string;
  fg: string;
  dot: string;
} {
  switch (category) {
    case "Good":
      return { bg: "#dcfce7", fg: "#166534", dot: "#22c55e" };
    case "Satisfactory":
      return { bg: "#ecfccb", fg: "#3f6212", dot: "#84cc16" };
    case "Moderate":
      return { bg: "#fef9c3", fg: "#854d0e", dot: "#eab308" };
    case "Poor":
      return { bg: "#ffedd5", fg: "#9a3412", dot: "#f97316" };
    case "Very Poor":
      return { bg: "#fee2e2", fg: "#991b1b", dot: "#ef4444" };
    case "Severe":
      return { bg: "#fce7f3", fg: "#881337", dot: "#881337" };
    default:
      return { bg: "#f1f5f9", fg: "#475569", dot: "#94a3b8" };
  }
}

export interface ThresholdEvalInput {
  p50: number | null | undefined;
  p90: number | null | undefined;
  hourly?: Array<{ time: string; pm25: number | null }>;
}

export function evaluateThresholdLocal(
  input: ThresholdEvalInput,
  metric: "pm25" | "aqi_subindex",
  threshold: number,
): {
  status: AlertStatus;
  first_crossing_time: string | null;
  note: string;
} {
  if (input.p50 == null || input.p90 == null) {
    return {
      status: "unavailable",
      first_crossing_time: null,
      note: "Forecast range is unavailable for this location.",
    };
  }
  const val50 =
    metric === "aqi_subindex" ? pm25ToAqiSubindex(input.p50) : input.p50;
  const val90 =
    metric === "aqi_subindex" ? pm25ToAqiSubindex(input.p90) : input.p90;

  if (val50 == null || val90 == null) {
    return {
      status: "unavailable",
      first_crossing_time: null,
      note: "Forecast values could not be evaluated.",
    };
  }

  let status: AlertStatus = "unlikely";
  if (val50 >= threshold) {
    status = "likely";
  } else if (val90 >= threshold) {
    status = "possible";
  }

  let firstCrossing: string | null = null;
  if (input.hourly && input.hourly.length > 0) {
    for (const point of input.hourly) {
      if (point.pm25 == null) continue;
      const pointVal =
        metric === "aqi_subindex" ? pm25ToAqiSubindex(point.pm25) : point.pm25;
      if (pointVal != null && pointVal >= threshold) {
        firstCrossing = point.time;
        break;
      }
    }
  }

  const note =
    firstCrossing != null
      ? `First reaches ${threshold} ${metric === "pm25" ? "µg/m³" : "AQI"} around ${formatIstTime(firstCrossing)} (indicative hourly shape).`
      : status === "unlikely"
        ? "The forecast does not reach this threshold in the available period."
        : "Daily range crosses threshold; indicative hourly crossing time unavailable.";

  return { status, first_crossing_time: firstCrossing, note };
}

export function formatIstTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
