import { CalendarDays } from "lucide-react";
import type { Period } from "../../types/map";
export default function Timeline({
  period,
  set,
}: {
  period: Period;
  set: (p: Period) => void;
}) {
  return (
    <div className="timeline">
      <CalendarDays size={16} />
      {(["today", "tomorrow"] as const).map((p) => (
        <button key={p} aria-pressed={p === period} onClick={() => set(p)}>
          {p === "today" ? "Selected hour" : "City forecast"}
        </button>
      ))}
    </div>
  );
}
