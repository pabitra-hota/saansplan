"use client";

import React, { useState } from "react";
import { MessageCircle, Send, Sparkles, X } from "lucide-react";
import { useSaansPlan } from "../../context/saansplan-context";
import { fetchChat } from "../../lib/api";
import type { ChatMessage } from "../../types/saansplan";

const SUGGESTED_EN = [
  "Can I go running in Dwarka tomorrow morning?",
  "What is driving tomorrow's air quality here?",
  "Is it safe for an elderly evening walk?",
];

const SUGGESTED_HI = [
  "क्या कल स्कूल के बाहर प्रार्थना सभा ठीक रहेगी?",
  "कल की हवा कैसी रहेगी?",
  "क्या कल सुबह दौड़ना सुरक्षित है?",
];

export function AskSaansPlanDrawer() {
  const {
    chatOpen,
    setChatOpen,
    replayDate, calendarHour, cityForecast, selectedLocation,
    language,
    t,
  } = useSaansPlan();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);

  const suggestions = language === "hi" ? SUGGESTED_HI : SUGGESTED_EN;

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || typing || !selectedLocation) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const nextMessages = [...messages, userMsg].slice(-10);
    setMessages(nextMessages);
    setInput("");
    setTyping(true);

    const history = nextMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const reading = selectedLocation.current_air;
    const observation = reading ? reading.pm25 + " µg/m³ at " + reading.time : t.common.not_available;
    const res = calendarHour && !cityForecast
      ? { ok: false as const, error: selectedLocation.name + " · " + calendarHour.replace("T", " ") + ":00 IST · PM2.5 " + observation }
      : await fetchChat({
      message: calendarHour ? trimmed + "\nSelected hour: " + calendarHour + ":00 IST. Location: " + selectedLocation.name + ". Hourly PM2.5: " + observation : trimmed,
      issue_date: replayDate,
      location_id: selectedLocation.id,
      language,
      history,
    });

    if (res.ok) {
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.data.answer,
        tools_used: res.data.tools_used,
        sources: res.data.sources,
        generated_by: res.data.generated_by,
      };
      setMessages((prev) => [...prev, assistantMsg].slice(-10));
    } else {
      const f = selectedLocation.forecast;
      const p50 = f?.tomorrow_p50 ?? selectedLocation.tomorrow;
      const p10 = f?.tomorrow_p10;
      const p90 = f?.tomorrow_p90;
      const cat = f?.category_p50 ?? "Unavailable";
      const directSummary =
        p50 != null
          ? `${selectedLocation.name}: Tomorrow likely ${p50} µg/m³${p10 != null && p90 != null ? ` (${p10}–${p90})` : ""} · ${cat}. Confidence: ${f?.confidence_text ?? t.common.not_available}.`
          : `${selectedLocation.name}: Tomorrow forecast is currently unavailable.`;

      const fallbackMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: `${res.error}\n\n${directSummary}`,
        offlineFallback: true,
      };
      setMessages((prev) => [...prev, fallbackMsg].slice(-10));
    }
    setTyping(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setChatOpen(true)}
        aria-label={t.common.ask_saansplan}
        className="fixed right-4 bottom-20 z-40 flex min-h-[48px] items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white shadow-lg transition hover:brightness-110 md:bottom-6 md:right-6"
        style={{ background: "var(--teal)" }}
      >
        <MessageCircle size={18} />
        <span>{t.common.ask_saansplan}</span>
      </button>

      {chatOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={t.common.ask_saansplan}
        >
          <div
            className="flex h-full w-full max-w-md flex-col border-l shadow-2xl"
            style={{
              background: "var(--panel)",
              borderColor: "var(--line)",
            }}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{ borderColor: "var(--line)" }}
            >
              <div className="flex items-center gap-2">
                <Sparkles size={18} style={{ color: "var(--teal)" }} />
                <div>
                  <h2 className="text-sm font-semibold">
                    {t.common.ask_saansplan}
                  </h2>
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    {selectedLocation?.name ?? "Delhi NCR"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                aria-label="Close chat"
                className="grid min-h-[44px] min-w-[44px] place-items-center rounded-xl"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    {language === "hi"
                      ? "सुझाए गए प्रश्न:"
                      : "Suggested questions:"}
                  </p>
                  <div className="flex flex-col gap-2">
                    {suggestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void sendQuestion(q)}
                        className="min-h-[44px] rounded-xl border px-3 py-2 text-left text-xs transition"
                        style={{
                          borderColor: "var(--line)",
                          background: "var(--page)",
                        }}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className="max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm"
                    style={{
                      background:
                        m.role === "user" ? "var(--teal)" : "var(--page)",
                      color: m.role === "user" ? "#ffffff" : "var(--ink)",
                      border:
                        m.role === "assistant"
                          ? "1px solid var(--line)"
                          : "none",
                    }}
                  >
                    {m.content}
                  </div>
                  {m.tools_used && m.tools_used.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {m.tools_used.map((tool) => (
                        <span
                          key={tool}
                          className="rounded-full border px-2 py-0.5 text-[10px] font-medium"
                          style={{
                            borderColor: "var(--line)",
                            color: "var(--muted)",
                          }}
                        >
                          {tool}
                        </span>
                      ))}
                    </div>
                  )}
                  {m.sources && m.sources.length > 0 && (
                    <p
                      className="mt-0.5 text-[10px]"
                      style={{ color: "var(--muted)" }}
                    >
                      Sources: {m.sources.join(", ")}
                    </p>
                  )}
                </div>
              ))}

              {typing && (
                <div
                  className="inline-block rounded-2xl border px-3.5 py-2 text-xs"
                  style={{
                    background: "var(--page)",
                    borderColor: "var(--line)",
                    color: "var(--muted)",
                  }}
                >
                  {language === "hi" ? "सोच रहा है…" : "Thinking…"}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendQuestion(input);
              }}
              className="flex items-center gap-2 border-t p-3"
              style={{ borderColor: "var(--line)" }}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  language === "hi"
                    ? "अपना सवाल पूछें…"
                    : "Ask about tomorrow's air…"
                }
                className="min-h-[44px] flex-1 rounded-xl border bg-transparent px-3 text-sm outline-none"
                style={{ borderColor: "var(--line)" }}
              />
              <button
                type="submit"
                disabled={typing || !input.trim()}
                aria-label="Send message"
                className="grid min-h-[44px] min-w-[44px] place-items-center rounded-xl text-white disabled:opacity-40"
                style={{ background: "var(--teal)" }}
              >
                <Send size={16} />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
