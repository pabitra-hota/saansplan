export const bands = [
  ["Good", 30, "#22C55E"],
  ["Satisfactory", 60, "#84CC16"],
  ["Moderate", 90, "#EAB308"],
  ["Poor", 120, "#F97316"],
  ["Very Poor", 250, "#EF4444"],
  ["Severe", Infinity, "#881337"],
] as const;
export function band(value: number | null) {
  return value !== null && Number.isFinite(value) && value >= 0
    ? bands.find((b) => value <= b[1])!
    : (["Insufficient data", 0, "#94a3b8"] as const);
}
export const unknownBand = band(null);
export function severityColor(name: string) {
  return bands.find(([severity]) => severity === name)?.[2] ?? unknownBand[2];
}
export function warningSymbol(value: number | null) {
  const severity = band(value)[0];
  if (severity === unknownBand[0]) return "ⓘ";
  if (severity === "Severe") return "◆";
  return severity === "Poor" || severity === "Very Poor" ? "▲" : "";
}
