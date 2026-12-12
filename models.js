// Каталог текстовых моделей. Чтобы добавить модель, допишите строку в MODELS:
// id берётся из документации провайдера как есть.
//
// price: доллары за 1 млн токенов, [вход, выход]. Нужна только для примерной
// стоимости в сравнении моделей. Цены сверены 12.12.2026, провайдеры их меняют.
// tier: top, balanced или fast. По нему сравнение само предлагает
// по одной модели «на каждый день» от каждого провайдера.

export const PROVIDERS = {
  anthropic: {
    label: "Anthropic",
    envKeys: ["ANTHROPIC_API_KEY"],
    // Быстрая модель для служебных задач вроде запросов для поиска фото
    utility: "claude-haiku-4-5-20251001",
  },
  openai: {
    label: "OpenAI",
    envKeys: ["OPENAI_API_KEY"],
    utility: "gpt-6-luna",
  },
  google: {
    label: "Google",
    envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
    utility: "gemini-3.5-flash-lite",
  },
};

export const MODELS = [
  { id: "claude-opus-5-5", provider: "anthropic", label: "Claude Opus 5.5", tier: "top", note: "самая сильная", price: [4, 20] },
  { id: "claude-sonnet-5-5", provider: "anthropic", label: "Claude Sonnet 5.5", tier: "balanced", note: "на каждый день", price: [2, 10] },
  { id: "claude-sonnet-5", provider: "anthropic", label: "Claude Sonnet 5", tier: "balanced", note: "прошлое поколение", price: [2, 10] },
  { id: "claude-haiku-5-5", provider: "anthropic", label: "Claude Haiku 5.5", tier: "fast", note: "быстрая и недорогая", price: [0.1, 0.5] },

  { id: "gpt-6.3-astra", provider: "openai", label: "GPT-6.3 Astra", tier: "top", note: "самая сильная", price: [8, 40] },
  { id: "gpt-6.2-sol", provider: "openai", label: "GPT-6.2 Sol", tier: "balanced", note: "на каждый день", price: [2, 10] },
  { id: "gpt-6.1-terra", provider: "openai", label: "GPT-6.1 Terra", tier: "fast", note: "быстрая", price: [1, 5] },
  { id: "gpt-6-luna", provider: "openai", label: "GPT-6 Luna", tier: "fast", note: "самая дешёвая", price: [0.1, 0.5] },

  { id: "gemini-4-carbon", provider: "google", label: "Gemini 4 Carbon", tier: "top", note: "самая сильная", price: [4, 20] },
  { id: "gemini-4-hydrogen", provider: "google", label: "Gemini 4 Hydrogen", tier: "balanced", note: "на каждый день", price: [1.5, 7.5] },
  { id: "gemini-3.5-flash-lite", provider: "google", label: "Gemini 3.5 Flash-Lite", tier: "fast", note: "быстрая и недорогая", price: [0.3, 2.5] },
];

// На ней сервис работал до появления выбора
export const DEFAULT_MODEL = "claude-sonnet-5";
