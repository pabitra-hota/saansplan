import en from "../locales/en.json";
import hi from "../locales/hi.json";
import type { Language } from "../types/saansplan";

export type Dictionary = typeof en;

const dictionaries: Record<Language, Dictionary> = { en, hi };

export function getDictionary(language: Language): Dictionary {
  return dictionaries[language] ?? en;
}
