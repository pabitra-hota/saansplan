"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { fetchJsonWithTimeout, loadConditions, loadEvaluation, fetchNews } from "../lib/api";
import { CityForecastSchema, CityEvaluationSchema, type CityForecast, type CityEvaluation } from "../lib/city-model";
import { localities, isModelLocation } from "../lib/model-locations";
import { istHourKey, parseIstHour } from "../lib/ist-hour";
import { getDictionary, type Dictionary } from "../lib/i18n";
import type {
  NewsItem,
  EvaluationResponse,
  ForecastApiResponse,
  ForecastLocationRecord,
  Language,
  MapLayerType,
  Persona,
  RoutineItem,
} from "../types/saansplan";
import type { Period } from "../types/map";
import { useTheme } from "../components/maps/use-theme";

const DEFAULT_ROUTINE: RoutineItem[] = [
  { label: "School run", time: "07:30" },
  { label: "Office commute", time: "09:00" },
  { label: "Evening walk", time: "18:00" },
];

export interface FeedbackState {
  yes: number;
  no: number;
  lastVote: "yes" | "no" | null;
}

interface SaansPlanContextValue {
  calendarHour: string;
  setCalendarHour: (hour: string) => void;
  replayDate?: string;
  selectedLocationId: string;
  setSelectedLocationId: (id: string) => void;
  selectedLocation: ForecastLocationRecord | null;
  locations: ForecastLocationRecord[];

  persona: Persona;
  setPersona: (p: Persona) => void;

  language: Language;
  setLanguage: (l: Language) => void;
  t: Dictionary;

  dark: boolean;
  toggleTheme: () => void;

  feedStatus: "loading" | "available" | "unavailable";
  dataGeneratedAt: string | null;
  news: NewsItem[];
  newsStatus: "loading" | "available" | "unavailable";
  refreshNews: () => void;

  mapPeriod: Period;
  setMapPeriod: (p: Period) => void;
  mapLayer: MapLayerType;
  setMapLayer: (l: MapLayerType) => void;

  thresholdMetric: "pm25" | "aqi_subindex";
  setThresholdMetric: (m: "pm25" | "aqi_subindex") => void;
  thresholdValue: number;
  setThresholdValue: (v: number) => void;

  routine: RoutineItem[];
  setRoutine: (items: RoutineItem[]) => void;

  cityForecast: CityForecast | null;
  cityEvaluation: CityEvaluation | null;
  modelLoading: boolean;
  forecastData: ForecastApiResponse | null;
  evaluationData: EvaluationResponse | null;
  loadingForecast: boolean;
  loadingEvaluation: boolean;
  refreshAll: () => Promise<void>;

  feedback: FeedbackState;
  recordFeedback: (vote: "yes" | "no") => void;

  nearestNotice: string | null;
  setNearestNotice: (msg: string | null) => void;
  locationPromptDismissed: boolean;
  dismissLocationPrompt: () => void;

  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
}

const SaansPlanContext = createContext<SaansPlanContextValue | null>(null);

export function SaansPlanProvider({ children }: { children: React.ReactNode }) {
  const { dark, toggle: toggleTheme } = useTheme();
  const [selectedLocationId, setSelectedLocationIdState] =
    useState<string>("dtu");
  const [persona, setPersonaState] = useState<Persona>("commuter");
  const [language, setLanguageState] = useState<Language>("en");
  const [feedStatus, setFeedStatus] = useState<
    "loading" | "available" | "unavailable"
  >("loading");
  const [news, setNews] = useState<NewsItem[]>([]);
  const [newsStatus, setNewsStatus] = useState<
    "loading" | "available" | "unavailable"
  >("loading");
  const [newsRevision, setNewsRevision] = useState(0);

  const [mapPeriod, setMapPeriod] = useState<Period>("tomorrow");
  const [mapLayer, setMapLayer] = useState<MapLayerType>("pollution");
  const [thresholdMetric, setThresholdMetricState] = useState<
    "pm25" | "aqi_subindex"
  >("pm25");
  const [thresholdValue, setThresholdValue] = useState<number>(60);

  const [routine, setRoutineState] = useState<RoutineItem[]>(DEFAULT_ROUTINE);
  const [cityForecast, setCityForecast] = useState<CityForecast | null>(null);
  const [cityEvaluation, setCityEvaluation] = useState<CityEvaluation | null>(null);
  const [modelLoading, setModelLoading] = useState(true);
  const [forecastData, setForecastData] = useState<ForecastApiResponse | null>(
    null,
  );
  const [evaluationData, setEvaluationData] =
    useState<EvaluationResponse | null>(null);
  const [loadingForecast, setLoadingForecast] = useState<boolean>(true);
  const [loadingEvaluation, setLoadingEvaluation] = useState<boolean>(true);

  const [feedback, setFeedback] = useState<FeedbackState>({
    yes: 0,
    no: 0,
    lastVote: null,
  });

  const [nearestNotice, setNearestNotice] = useState<string | null>(null);
  const [locationPromptDismissed, setLocationPromptDismissed] =
    useState<boolean>(false);
  const [chatOpen, setChatOpen] = useState<boolean>(false);
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);

  // Hydrate persisted client preferences safely
  useEffect(() => {
    try {
      const savedHour = sessionStorage.getItem("saansplan-hour");
      if (savedHour && Number.isFinite(parseIstHour(savedHour))) setHour(savedHour);
      const savedLoc = localStorage.getItem("saansplan-location");
      if (savedLoc && isModelLocation(savedLoc)) setSelectedLocationIdState(savedLoc);

      const savedLang = localStorage.getItem("saansplan-lang");
      if (savedLang === "en" || savedLang === "hi") setLanguageState(savedLang);

      const savedPersona = localStorage.getItem("saansplan-persona");
      if (
        savedPersona === "parent" ||
        savedPersona === "commuter" ||
        savedPersona === "elderly" ||
        savedPersona === "runner" ||
        savedPersona === "outdoor_worker"
      ) {
        setPersonaState(savedPersona);
      }

      const savedRoutine = localStorage.getItem("saansplan-routine");
      if (savedRoutine) {
        const parsed = JSON.parse(savedRoutine);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRoutineState(parsed);
        }
      }

      const savedFeedback = localStorage.getItem("saansplan-feedback");
      if (savedFeedback) {
        const parsed = JSON.parse(savedFeedback);
        if (typeof parsed?.yes === "number" && typeof parsed?.no === "number") {
          setFeedback(parsed);
        }
      }

      const dismissed = localStorage.getItem("saansplan-loc-prompt-dismissed");
      if (dismissed === "1") setLocationPromptDismissed(true);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setSelectedLocationId = useCallback((id: string) => {
    if (!isModelLocation(id)) return;
    setSelectedLocationIdState(id);
    try {
      localStorage.setItem("saansplan-location", id);
    } catch {}
  }, []);

  const setPersona = useCallback((p: Persona) => {
    setPersonaState(p);
    try {
      localStorage.setItem("saansplan-persona", p);
    } catch {}
  }, []);

  const setLanguage = useCallback((l: Language) => {
    setLanguageState(l);
    try {
      localStorage.setItem("saansplan-lang", l);
    } catch {}
  }, []);

  const setRoutine = useCallback((items: RoutineItem[]) => {
    setRoutineState(items);
    try {
      localStorage.setItem("saansplan-routine", JSON.stringify(items));
    } catch {}
  }, []);

  const setThresholdMetric = useCallback((m: "pm25" | "aqi_subindex") => {
    setThresholdMetricState(m);
    setThresholdValue(m === "pm25" ? 60 : 300);
  }, []);

  const recordFeedback = useCallback((vote: "yes" | "no") => {
    setFeedback((prev) => {
      const next: FeedbackState = {
        yes: prev.yes + (vote === "yes" ? 1 : 0),
        no: prev.no + (vote === "no" ? 1 : 0),
        lastVote: vote,
      };
      try {
        localStorage.setItem("saansplan-feedback", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const dismissLocationPrompt = useCallback(() => {
    setLocationPromptDismissed(true);
    try {
      localStorage.setItem("saansplan-loc-prompt-dismissed", "1");
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const latestLoad = useRef(0);
  const [calendarHour, setHour] = useState("");
  const setCalendarHour = (hour: string) => {
    if (hour === calendarHour || (hour && !Number.isFinite(parseIstHour(hour)))) return;
    ++latestLoad.current;
    setHour(hour);
    try { sessionStorage.setItem("saansplan-hour", hour); } catch {}
    setForecastData(null);
    setCityForecast(null);
    setLoadingForecast(true);
    setModelLoading(true);
    setFeedStatus("loading");
  };
  const day = calendarHour.slice(0, 10);
  const replayDate = calendarHour && day < istHourKey(Date.now()).slice(0, 10)
    ? istHourKey(parseIstHour(calendarHour) - (calendarHour.slice(-2) < "18" ? 86400000 : 0)).slice(0, 10)
    : undefined;
  const loadAll = useCallback(async () => {
    const request = ++latestLoad.current;
    const conditions = loadConditions(calendarHour)
      .then((data) => {
        if (request !== latestLoad.current) return;
        setForecastData({ ...data, locations: data.locations.filter(l => isModelLocation(l.id)), map_surfaces: [] });
        const hasReadings = data.archive ? data.saved_prediction || data.locations.some(l =>
          l.current_air || l.hourly_aqi_unverified || l.daily_observation?.pm25 != null || l.daily_observation?.aqi != null ||
          l.weather_hourly?.some(w => Object.values(w).some(v => typeof v === "number"))
        ) : data.locations.length;
        setFeedStatus(hasReadings ? "available" : "unavailable");
      })
      .catch(() => {
        if (request !== latestLoad.current) return;
        setFeedStatus("unavailable");
        setForecastData(null);
      })
      .finally(() => {
        if (request === latestLoad.current) setLoadingForecast(false);
      });
    const evaluation = loadEvaluation().then((data) => {
      if (request === latestLoad.current) {
        setEvaluationData(data);
        setLoadingEvaluation(false);
      }
    });
    const forecastQuery = replayDate ? "?issue_date=" + replayDate + "&mode=historical_replay" : calendarHour ? "?mode=live_model" : "";
    const forecast = fetchJsonWithTimeout("/api/engine/forecast" + forecastQuery, CityForecastSchema, undefined, 65000).catch(() => null).then(f => {
      if (request === latestLoad.current) { setCityForecast(f && (!day || f.issue_date === day || f.target_date === day || f.issue_date === replayDate) ? f : null); setModelLoading(false); }
    });
    const scorecard = fetchJsonWithTimeout("/api/engine/evaluation", CityEvaluationSchema, undefined, 20000).catch(() => null).then(e => {
      if (request === latestLoad.current) setCityEvaluation(e);
    });
    await Promise.all([conditions, evaluation, forecast, scorecard]);
  }, [calendarHour, day, replayDate]);

  useEffect(() => {
    void loadAll();
    const refresh = () => {
      if (!document.hidden) void loadAll();
    };
    const timer = window.setInterval(refresh, 600000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      latestLoad.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [loadAll]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    setNews([]);
    setNewsStatus("loading");
    async function refresh() {
      if (document.hidden) return;
      const id = ++revision;
      const result = await fetchNews(language, calendarHour);
      if (!active || revision !== id) return;
      setNews(result.ok ? result.data : []);
      setNewsStatus(result.ok ? "available" : "unavailable");
    }
    void refresh();
    const timer = window.setInterval(refresh, 300000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [language, newsRevision, calendarHour]);

  const locations = useMemo<ForecastLocationRecord[]>(
    () =>
      forecastData?.locations.length ? forecastData.locations :
      localities.map((l) => ({
        ...l,
        coordinates: [l.coordinates[0], l.coordinates[1]],
        today: null,
        tomorrow: null,
      })),
    [forecastData],
  );
  const selectedLocation = useMemo(() => {
    if (!locations.length) return null;
    return (
      locations.find((l) => l.id === selectedLocationId) ?? locations[0] ?? null
    );
  }, [locations, selectedLocationId]);

  const t = useMemo(() => getDictionary(language), [language]);

  const value: SaansPlanContextValue = {
    calendarHour, setCalendarHour, replayDate,
    selectedLocationId,
    setSelectedLocationId,
    selectedLocation,
    locations,
    persona,
    setPersona,
    language,
    setLanguage,
    t,
    dark,
    toggleTheme,
    feedStatus,
    dataGeneratedAt: forecastData?.generated_at ?? null,
    news,
    newsStatus,
    refreshNews: () => setNewsRevision((r) => r + 1),
    mapPeriod,
    setMapPeriod,
    mapLayer,
    setMapLayer,
    thresholdMetric,
    setThresholdMetric,
    thresholdValue,
    setThresholdValue,
    routine,
    setRoutine,
    cityForecast, cityEvaluation, modelLoading,
    forecastData,
    evaluationData,
    loadingForecast,
    loadingEvaluation,
    refreshAll: () => loadAll(),
    feedback,
    recordFeedback,
    nearestNotice,
    setNearestNotice,
    locationPromptDismissed,
    dismissLocationPrompt,
    chatOpen,
    setChatOpen,
    pickerOpen,
    setPickerOpen,
  };

  return (
    <SaansPlanContext.Provider value={value}>
      {children}
    </SaansPlanContext.Provider>
  );
}

export function useSaansPlan() {
  const ctx = useContext(SaansPlanContext);
  if (!ctx) {
    throw new Error("useSaansPlan must be used inside SaansPlanProvider");
  }
  return ctx;
}
