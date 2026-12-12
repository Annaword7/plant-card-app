// Единая точка входа ко всем текстовым моделям: Anthropic, OpenAI, Google.
// Остальной сервер не знает, чья модель выбрана: он зовёт generate() и получает текст.

import Anthropic from "@anthropic-ai/sdk";
import { isBillingError } from "./billing.js";
import { MODELS, PROVIDERS } from "./models.js";

const TIMEOUT = 180_000;

// Модели с рассуждением тратят лимит ответа и на само рассуждение.
// Без запаса текст обрывается на середине или не приходит вовсе.
const REASONING_HEADROOM = 8000;

// Глубина рассуждения. Для текста про растение хватает низкой, а ответ приходит быстрее.
// Значение low понимают все модели каталога у всех трёх провайдеров.
const EFFORT = "low";

// Эти модели Claude не дают выключить рассуждение (thinking: disabled вернёт 400),
// глубину им задаёт effort. Остальным рассуждение выключаем, как и было раньше.
const CLAUDE_ADAPTIVE = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

const byId = new Map(MODELS.map(m => [m.id, m]));

export const findModel = (id) => byId.get(id);

const providerOf = (id) =>
  byId.get(id)?.provider || Object.keys(PROVIDERS).find(p => PROVIDERS[p].utility === id);

const apiKey = (provider) => PROVIDERS[provider].envKeys.map(k => process.env[k]).find(Boolean);

export const isAvailable = (provider) => !!apiKey(provider);

// friendly: текст ошибки написан нами по-русски, его можно показать человеку как есть.
// Без флага это сырой ответ провайдера, он уходит в detail.
export class LlmError extends Error {
  constructor(message, { status, code, type, friendly = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.type = type;
    this.friendly = friendly;
  }
}

const friendly = (message, status) => new LlmError(message, { status, friendly: true });

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const RETRYABLE = new Set([408, 429, 500, 502, 503, 529]);

// OpenAI и Google зовём по HTTP напрямую: запрос у обоих простой,
// и ради него не стоит тянуть ещё два SDK.
async function postJson(provider, url, headers, body) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (e) {
      if (e.name === "TimeoutError") throw friendly("Модель не ответила за три минуты", 504);
      if (attempt < 1) {
        await sleep(1000);
        continue;
      }
      throw friendly(`Нет связи с сервером модели: ${e.message}`, 502);
    }

    const data = await res.json().catch(() => null);
    if (res.ok) {
      if (!data) throw friendly("Сервер модели прислал пустой ответ", 502);
      return data;
    }

    // OpenAI: { error: { message, type, code } }
    // Google: { error: { code: 429, message, status: "RESOURCE_EXHAUSTED" } }
    const raw = data?.error || {};
    const err = new LlmError(raw.message || `Сервер модели ответил ${res.status}`, {
      status: res.status,
      code: raw.status || raw.code,
      type: raw.type,
    });
    err.provider = provider;
    // Пустой баланс повтором не лечится, а частые запросы и сбои на той стороне лечатся
    if (attempt < 1 && RETRYABLE.has(res.status) && !isBillingError(err)) {
      await sleep(1500);
      continue;
    }
    throw err;
  }
}

// ---------- провайдеры ----------
// Каждый возвращает { text, input, output, truncated }.
// input и output: токены на входе и выходе, рассуждение входит в output.

let anthropic;

async function callAnthropic({ model, system, user, maxTokens, key }) {
  anthropic ??= new Anthropic({ apiKey: key });
  const adaptive = CLAUDE_ADAPTIVE.has(model);
  const message = await anthropic.messages.create(
    {
      model,
      max_tokens: adaptive ? maxTokens + REASONING_HEADROOM : maxTokens,
      ...(adaptive ? { output_config: { effort: EFFORT } } : { thinking: { type: "disabled" } }),
      ...(system ? { system } : {}),
      messages: [{ role: "user", content: user }],
    },
    { timeout: TIMEOUT }
  );
  if (message.stop_reason === "refusal") throw friendly("Модель отказалась отвечать на этот запрос", 422);
  return {
    // С рассуждением первым блоком идёт thinking, поэтому текст собираем по типу
    text: message.content.filter(b => b.type === "text").map(b => b.text).join(""),
    input: message.usage?.input_tokens,
    output: message.usage?.output_tokens,
    truncated: message.stop_reason === "max_tokens",
  };
}

async function callOpenAI({ model, system, user, maxTokens, key }) {
  const data = await postJson(
    "openai",
    "https://api.openai.com/v1/responses",
    { Authorization: `Bearer ${key}` },
    {
      model,
      ...(system ? { instructions: system } : {}),
      input: user,
      max_output_tokens: maxTokens + REASONING_HEADROOM,
      reasoning: { effort: EFFORT },
      // Разговор не продолжаем, хранить его на стороне OpenAI незачем
      store: false,
    }
  );
  if (data.status === "failed") {
    throw new LlmError(data.error?.message || "Модель не смогла ответить", { status: 502, code: data.error?.code });
  }
  // В output лежат и рассуждения, и сам ответ: берём только сообщения
  const parts = (data.output || []).filter(item => item.type === "message").flatMap(item => item.content || []);
  if (parts.some(p => p.type === "refusal")) throw friendly("Модель отказалась отвечать на этот запрос", 422);
  return {
    text: parts.filter(p => p.type === "output_text").map(p => p.text).join(""),
    input: data.usage?.input_tokens,
    output: data.usage?.output_tokens,
    truncated: data.status === "incomplete",
  };
}

async function callGoogle({ model, system, user, maxTokens, key }) {
  const data = await postJson(
    "google",
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    { "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
    {
      model,
      ...(system ? { system_instruction: system } : {}),
      input: user,
      generation_config: {
        max_output_tokens: maxTokens + REASONING_HEADROOM,
        thinking_level: EFFORT,
      },
      store: false,
    }
  );
  if (data.status === "failed") {
    const reason = data.errors?.[0]?.message || data.error?.message;
    throw new LlmError(reason || "Модель не смогла ответить", { status: 502 });
  }
  const text = (data.steps || [])
    .filter(step => step.type === "model_output")
    .flatMap(step => step.content || [])
    .filter(block => block.type === "text")
    .map(block => block.text)
    .join("");
  const usage = data.usage;
  return {
    text,
    input: usage?.total_input_tokens,
    // Google считает рассуждение отдельно от ответа, а берёт за него как за ответ
    output: usage && (usage.total_output_tokens || 0) + (usage.total_thought_tokens || 0),
    truncated: data.status === "incomplete",
  };
}

const ADAPTERS = { anthropic: callAnthropic, openai: callOpenAI, google: callGoogle };

// ---------- общий вызов ----------

// maxTokens: сколько нужно на сам ответ. Запас на рассуждение добавляется здесь.
export async function generate({ model, system, user, maxTokens }) {
  const provider = providerOf(model);
  if (!provider) throw friendly(`Модели ${model} нет в списке`, 400);

  const started = Date.now();
  try {
    const key = apiKey(provider);
    if (!key) {
      throw friendly(`${PROVIDERS[provider].label} не подключён: нет ключа ${PROVIDERS[provider].envKeys[0]}`, 503);
    }
    const out = await ADAPTERS[provider]({ model, system, user, maxTokens, key });
    if (!out.text.trim()) {
      throw friendly(
        out.truncated
          ? "Модель потратила весь лимит на рассуждение и не успела ответить"
          : "Модель вернула пустой ответ",
        502
      );
    }
    return { ...out, model, provider, ms: Date.now() - started };
  } catch (e) {
    // По провайдеру сервер понимает, чей баланс кончился
    e.provider ??= provider;
    throw e;
  }
}

// Примерная стоимость запроса в долларах. null, если цена или счётчики неизвестны.
export function costOf(modelId, { input, output }) {
  const price = byId.get(modelId)?.price;
  if (!price || input == null || output == null) return null;
  return (input * price[0] + output * price[1]) / 1e6;
}

// ---------- каталог для интерфейса ----------

export const listModels = () =>
  MODELS.map(({ id, label, provider, tier, note }) => ({
    id, label, provider, tier, note,
    available: isAvailable(provider),
  }));

export const listProviders = () =>
  Object.entries(PROVIDERS).map(([id, p]) => ({
    id,
    label: p.label,
    envKey: p.envKeys[0],
    available: isAvailable(id),
  }));

// Быстрая модель того же провайдера: служебным задачам большая ни к чему
export const utilityModelFor = (modelId) => PROVIDERS[providerOf(modelId)]?.utility;
