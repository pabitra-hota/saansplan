# SaansPlan Frontend Prompt Log

## Milestone 1 — Foundation
- Installed `recharts`.
- Created `config/ventilation.json` (`poor_below: 2000`, `fair_upper: 6000`).
- Created `lib/air-quality.ts` with ventilation coefficient, classification, wind arrow rotation (`direction + 180`), CPCB PM2.5 → AQI sub-index, threshold evaluation (`>=`), and haversine distance helpers.
- Created `types/saansplan.ts` with strict TypeScript types and Zod schemas mirroring all backend endpoints.
- Created `lib/api.ts` with 8s timeout, Zod validation, and explicit `Live -> Cached -> Demo` fallback chain.
- Generated 9 synthetic demo scenarios + `evaluation.json` in `public/demo/`.
- Created `locales/en.json`, `locales/hi.json`, `lib/i18n.ts`, `context/saansplan-context.tsx`, `components/shell/app-shell.tsx`, `components/shell/location-picker.tsx`, `components/shell/chat-drawer.tsx`, and `components/ui/cards.tsx`.
- Fixed SSR `document` access in `components/maps/use-theme.ts` and moved existing map route to `/map` (`app/map/page.tsx`).
- Verified `npm run build` passed (routes `/` and `/map`).

## Milestone 2 — Overview & Location Flow
- Built verdict-first Overview page (`app/page.tsx`) with tomorrow `p50` + optional `p90` "possible" badge, `RangeBar`, confidence label, "Why?" link to `/forecast`, "Was this right?" local feedback counter, "Your day" routine cards, Today vs Tomorrow comparison, 4 weather chips, Air-Clearing Power tonight chip, data-freshness pill, 3 latest news headlines (with honest offline state), and link to `/map`.
- Verified `npm run build` passed.

## Milestone 3 — Weather & Air
- Created lazy-loaded Recharts components (`components/charts/weather-charts.tsx`) for the 48h synchronized timeline (`Temp`, `Wind`, `BLH`, `Rain`) and the two-panel PM2.5 vs Wind & Rain chart.
- Created `app/weather/page.tsx` with hero summary, 8 metric cards, 24h/48h horizon toggle, IST timestamps, Air-Clearing Power gauge + hourly strip + educational calculator, and cautious weather-influence driver cards.
- Verified `npm run build` passed.

## Milestone 4 — Map Layers
- Created `components/maps/weather-overlay-layer.tsx` with stable MapLibre `<Source id="weather-stations">` + `<Layer id="weather-station-circles">` and wind arrow `<Marker>`s rotated `direction + 180°`, sized by wind speed, and labelled in km/h.
- Updated `components/maps/map-legend.tsx` with dynamic legends for Pollution, Wind, Temperature (°C blue→red), Rainfall (mm), and Air-Clearing Power (Poor/Fair/Good).
- Updated `components/maps/location-panel.tsx` with forecast range, weather, Air-Clearing Power, freshness, and "Open forecast & why" link.
- Updated `components/maps/pollution-map.tsx` with layer selector, wind arrows overlay toggle, and forecast hour slider without remounting MapLibre.
- Verified `npm run build` passed.

## Milestone 5 — Alerts & Trust & Performance
- Created `components/charts/alerts-chart.tsx` and `app/alerts/page.tsx` with PM2.5 / AQI sub-index toggle, slider + quick picks, `>= threshold` evaluation via `/api/threshold` (with local fallback), threshold crossing chart with reference line & shaded warning zone, and browser Notification permission + 15-minute in-app check + evening reminder.
- Created `components/charts/trust-charts.tsx` and `app/trust/page.tsx` with model scorecard, severe-day catcher, Actual vs Predicted + Residual Error bar chart + MAE by month, range coverage, "Does weather help?" card, top 10 feature importance, local feedback count, and Demo lab scenario switcher.
- Verified `npm run build` passed.

## Milestone 6 — Forecast & Why, My Routine, News, Ask SaansPlan
- Created `app/forecast/page.tsx` with tomorrow range bar, CAMS & persistence comparison, AI Explainer (`/api/explain` + honest offline fallback), up/down driver bars, and "How the forecast works" box.
- Created `app/routine/page.tsx` with persona selector, editable routine slots, Advisor agent (`/api/advice` + honest offline fallback), "See a doctor if…" with `112` emergency number, and fixed CPCB disclaimer.
- Created `app/news/page.tsx` with `/api/news`, English/Hindi switch, Refresh button, "AI summary" badge, and verified external links.
- Verified `npm run build` passed across all 8 routes.

## Milestone 7 — Tests, Build & Docs
- Added `tests/saansplan-domain.test.ts` covering ventilation coefficient, threshold `>=` & first-crossing detection, PM2.5/AQI boundaries, wind-arrow rotation (`+180°`), Zod schema validation, and `Live -> Cached -> Demo` fallback chain.
- Updated `README.md` and `docs/DATA_CONTRACT.md`.
- Ran final `npm test` (13/13 passed) and `npm run build` (0 errors, 8 app routes).
