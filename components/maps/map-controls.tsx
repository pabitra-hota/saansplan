import { Plus, Minus, LocateFixed, Maximize, Layers3 } from "lucide-react";
export default function Controls({
  action,
  offline,
}: {
  offline: boolean;
  action: (key: string) => void;
}) {
  return (
    <div className="mapactions">
      {[
        [Plus, "Zoom in"],
        [Minus, "Zoom out"],
        [LocateFixed, "Reset view"],
        [Maximize, "Fullscreen"],
        [Layers3, "Map layers"],
      ].map(([I, k]) => {
        const Icon = I as typeof Plus;
        return (
          <button
            disabled={
              offline &&
              ["Zoom in", "Zoom out", "Reset view"].includes(String(k))
            }
            key={String(k)}
            title={String(k)}
            aria-label={String(k)}
            onClick={() => action(String(k))}
          >
            <Icon size={18} />
          </button>
        );
      })}
    </div>
  );
}
