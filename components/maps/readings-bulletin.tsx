import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  List,
  Pause,
  Play,
  Radio,
  X,
} from "lucide-react";
import type { Locality, Period, Surface } from "../../types/map";
import { band } from "../../lib/pollution-colors";

export default function ReadingsBulletin({
  locations,
  period,
  surface,
  select,
}: {
  locations: Locality[];
  period: Period;
  surface?: Surface;
  select: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{
    active: boolean;
    startX: number;
    startScroll: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScroll: 0, moved: false });

  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduce(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const moving = !paused && !dragging && !reduce && locations.length > 1;

  useEffect(() => {
    if (!moving) return;
    let rafId = 0;
    let last = performance.now();
    let carry = 0;

    const tick = (now: number) => {
      const el = windowRef.current;
      const dt = Math.min(100, now - last);
      last = now;
      if (el && el.scrollWidth > el.clientWidth) {
        carry += (dt / 1000) * 42;
        if (carry >= 1) {
          const step = Math.floor(carry);
          carry -= step;
          el.scrollLeft += step;
          const half = el.scrollWidth / 2;
          if (half > 0 && el.scrollLeft >= half) {
            el.scrollLeft -= half;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [moving]);

  function stepScroll(delta: number) {
    const el = windowRef.current;
    if (!el) return;
    const half = el.scrollWidth / 2;
    let next = el.scrollLeft + delta;
    if (half > 0) {
      if (next < 0) next += half;
      if (next >= half) next -= half;
    }
    el.scrollLeft = next;
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const el = windowRef.current;
    if (!el) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startScroll: el.scrollLeft,
      moved: false,
    };
    setDragging(true);
    el.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragState.current.active) return;
    const el = windowRef.current;
    if (!el) return;
    const dx = e.clientX - dragState.current.startX;
    if (Math.abs(dx) > 4) dragState.current.moved = true;
    const half = el.scrollWidth / 2;
    let next = dragState.current.startScroll - dx;
    if (half > 0) {
      while (next < 0) next += half;
      while (next >= half) next -= half;
    }
    el.scrollLeft = next;
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragState.current.active) return;
    dragState.current.active = false;
    setDragging(false);
    try {
      windowRef.current?.releasePointerCapture(e.pointerId);
    } catch {}
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      e.preventDefault();
      stepScroll(delta);
    }
  }

  if (!locations.length) return null;

  const issued =
    surface &&
    new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(surface.generated_at));

  return (
    <>
      <section className="readings-strip" aria-label="Regional PM2.5 forecast">
        <div className="readings-label">
          <Radio size={16} />
          <div>
            <strong>PM2.5 bulletin</strong>
            <small>
              {surface?.is_synthetic ? "Demo · " : ""}
              {period === "today" ? "Selected hour" : "City forecast"} · µg/m³
            </small>
          </div>
        </div>
        <div
          ref={windowRef}
          className={`readings-window${dragging ? " dragging" : ""}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          title="Drag left/right or scroll with mouse wheel"
        >
          <div className="readings-track">
            {[0, 1].map((copy) => (
              <div className="readings-group" key={copy}>
                {locations.map((l) => (
                  <button
                    type="button"
                    className="reading-item"
                    key={`${copy}-${l.id}`}
                    onClick={() => {
                      if (!dragState.current.moved) select(l.id);
                    }}
                  >
                    <i style={{ background: band(l[period])[2] }} />
                    {l.name}
                    <b>{l[period] ?? "—"}</b>
                    <small>{band(l[period])[0]}</small>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="readings-actions">
          <button
            type="button"
            aria-label="Scroll bulletin left"
            title="Move left"
            onClick={() => stepScroll(-180)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label={paused ? "Play scrolling" : "Pause scrolling"}
            aria-pressed={paused}
            title={paused ? "Play" : "Pause"}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <Play size={15} /> : <Pause size={15} />}
          </button>
          <button
            type="button"
            aria-label="Scroll bulletin right"
            title="Move right"
            onClick={() => stepScroll(180)}
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            aria-label="Open locality bulletin"
            onClick={() => dialog.current?.showModal()}
          >
            <List size={16} />
            <span>All readings</span>
          </button>
        </div>
      </section>
      <dialog
        ref={dialog}
        className="bulletin-dialog"
        aria-labelledby="bulletin-title"
      >
        <div className="row">
          <h2 id="bulletin-title">Locality bulletin</h2>
          <button
            type="button"
            aria-label="Close bulletin"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {surface?.source ?? "Locality readings"} · {period === "today" ? "Selected hour" : "Daily city forecast"} · PM2.5
          {issued && (
            <>
              <br />
              Issued {issued} IST
            </>
          )}
        </p>
        <div className="bulletin-table">
          <table>
            <thead>
              <tr>
                <th>Locality</th>
                <th>µg/m³</th>
                <th>Severity</th>
              </tr>
            </thead>
            <tbody>
              {locations.map((l) => (
                <tr key={l.id}>
                  <td>
                    <button
                      type="button"
                      onClick={() => {
                        dialog.current?.close();
                        select(l.id);
                      }}
                    >
                      {l.name}
                      <ArrowUpRight size={13} />
                    </button>
                  </td>
                  <td>{l[period] ?? "—"}</td>
                  <td>
                    <i style={{ background: band(l[period])[2] }} />
                    {band(l[period])[0]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <a
          href="https://airquality.cpcb.gov.in/ccr/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Official CPCB dashboard <ArrowUpRight size={14} />
        </a>
      </dialog>
    </>
  );
}
