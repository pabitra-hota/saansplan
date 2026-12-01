import { bands } from "../../lib/pollution-colors";
import type { MapLayerType } from "../../types/saansplan";

export default function Legend({
  layer = "pollution",
}: {
  layer?: MapLayerType;
}) {
  if (layer === "temperature") {
    const items = [
      ["<10°C", "#2563eb", "Cold"],
      ["10–16°C", "#06b6d4", "Cool"],
      ["16–22°C", "#f59e0b", "Mild"],
      ["22–28°C", "#f97316", "Warm"],
      [">28°C", "#dc2626", "Hot"],
    ];
    return (
      <details open className="legend">
        <summary>
          Temperature <small>°C (blue → red)</small>
        </summary>
        <div>
          {items.map(([label, color, desc]) => (
            <span key={label}>
              <i style={{ background: color }} />
              {label}
              <small>{desc}</small>
            </span>
          ))}
        </div>
      </details>
    );
  }

  if (layer === "rainfall") {
    const items = [
      ["0 mm", "#cbd5e1", "Dry"],
      ["<1 mm", "#60a5fa", "Light"],
      ["1–3 mm", "#2563eb", "Moderate"],
      [">3 mm", "#1e3a8a", "Heavy"],
    ];
    return (
      <details open className="legend">
        <summary>
          Rainfall <small>mm/h</small>
        </summary>
        <div>
          {items.map(([label, color, desc]) => (
            <span key={label}>
              <i style={{ background: color }} />
              {label}
              <small>{desc}</small>
            </span>
          ))}
        </div>
      </details>
    );
  }

  if (layer === "ventilation") {
    const items = [
      ["Poor", "#ef4444", "< 2,000 m²/s"],
      ["Fair", "#f59e0b", "2,000–6,000 m²/s"],
      ["Good", "#22c55e", "> 6,000 m²/s"],
    ];
    return (
      <details open className="legend">
        <summary>
          Air-Clearing Power <small>Ventilation coefficient</small>
        </summary>
        <div>
          {items.map(([label, color, desc]) => (
            <span key={label}>
              <i style={{ background: color }} />
              {label}
              <small>{desc}</small>
            </span>
          ))}
        </div>
      </details>
    );
  }

  if (layer === "wind") {
    return (
      <details open className="legend">
        <summary>
          Wind <small>Arrows point where wind blows (direction + 180°), km/h</small>
        </summary>
        <div>
          <span>
            <i style={{ background: "#0284c7" }} />
            Speed &amp; Direction
            <small>Larger arrow = faster wind</small>
          </span>
        </div>
      </details>
    );
  }

  return (
    <details open className="legend">
      <summary>
        PM2.5 severity <small>µg/m³</small>
      </summary>
      <div>
        {bands.map(([n, v, c], i) => (
          <span key={n}>
            <i style={{ background: c }} />
            {n}
            <small>
              {i === 0
                ? `0–${v}`
                : !Number.isFinite(v)
                  ? `>${bands[i - 1][1]}`
                  : `>${bands[i - 1][1]}–${v}`}
            </small>
          </span>
        ))}
      </div>
    </details>
  );
}
