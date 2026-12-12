import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { getPrompts, savePrompts, resetPrompts, getStorageInfo, findType } from "./prompts-store.js";
import { buildParamsPrompt, buildDescriptionPrompt, parseDescription } from "./prompt-builder.js";
import { searchImages, fetchImageAsDataUrl } from "./image-search.js";
import { isBillingError, outOfMoney } from "./billing.js";
import {
  LlmError, costOf, findModel, generate, isAvailable, listModels, listProviders, utilityModelFor,
} from "./llm.js";
import { PROVIDERS } from "./models.js";
import { getSelectedModel, saveSelectedModel } from "./settings-store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));

// Кончившийся баланс отдаём отдельным кодом: иначе человек видит
// «сервер ответил ошибкой» и не понимает, что делать дальше
function sendLlmError(res, e) {
  console.error(e);
  const provider = PROVIDERS[e.provider]?.label;
  if (isBillingError(e)) return res.status(402).json(outOfMoney(provider));
  // Свои сообщения показываем как есть. Ответ провайдера приходит по-английски,
  // поэтому человеку пишем, что случилось, а сам ответ кладём в detail.
  const error = e.friendly ? e.message : PROVIDER_ERRORS[e.status]?.(provider || "Провайдер") || "Модель ответила ошибкой";
  res.status(e.status || 500).json({ error, detail: e.message });
}

const PROVIDER_ERRORS = {
  401: (provider) => `${provider} не принял ключ. Проверьте его в переменных сервиса.`,
  404: (provider) => `${provider} не знает такую модель: её название устарело или у ключа нет к ней доступа.`,
  429: () => "Слишком много запросов к модели. Попробуйте через минуту.",
};

// Интерфейс присылает модель, которую человек видит на экране: общую настройку
// в эту секунду мог поменять кто-то другой. Без модели в запросе берём общую.
function pickModel(requested) {
  if (requested == null) return getSelectedModel();
  if (!findModel(requested)) {
    throw new LlmError(`Модели ${requested} нет в списке`, { status: 400, friendly: true });
  }
  return requested;
}

// Характеристики приходят JSON-массивом. Модели иногда оборачивают его в ```json
// или добавляют пару слов до и после, поэтому берём от первой [ до последней ].
function parseJsonArray(text) {
  try {
    const parsed = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  throw new LlmError("Модель прислала характеристики в непонятном виде", { status: 502, friendly: true });
}

// Serve built React app
app.use(express.static(join(__dirname, "dist")));

// ---------- Модели: список и общий выбор ----------

const modelsPayload = () => ({
  models: listModels(),
  providers: listProviders(),
  selected: getSelectedModel(),
});

app.get("/api/models", (req, res) => {
  res.json(modelsPayload());
});

app.put("/api/models/selected", (req, res) => {
  const model = findModel(req.body?.model);
  if (!model) return res.status(400).json({ error: "Такой модели нет в списке" });
  if (!isAvailable(model.provider)) {
    const { label, envKeys } = PROVIDERS[model.provider];
    return res.status(400).json({ error: `${label} не подключён: нет ключа ${envKeys[0]}` });
  }
  try {
    saveSelectedModel(model.id);
    res.json(modelsPayload());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Не удалось сохранить выбор", detail: e.message });
  }
});

// ---------- Промпты: чтение, правка, сброс ----------

app.get("/api/prompts", (req, res) => {
  res.json({ ...getPrompts(), storage: getStorageInfo() });
});

app.put("/api/prompts", (req, res) => {
  try {
    const saved = savePrompts(req.body);
    res.json({ ...saved, storage: getStorageInfo() });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/prompts/reset", (req, res) => {
  try {
    const saved = resetPrompts(req.body?.typeId);
    res.json({ ...saved, storage: getStorageInfo() });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

// ---------- Шаг 1: характеристики для карточки ----------

app.post("/api/plant-params", async (req, res) => {
  const { plantName, typeId } = req.body;
  if (!plantName || !plantName.trim()) {
    return res.status(400).json({ error: "plantName is required" });
  }

  const prompts = getPrompts();
  const type = findType(prompts, typeId);

  try {
    const { text } = await generate({
      model: pickModel(req.body.model),
      maxTokens: 1500,
      system: buildParamsPrompt(prompts, type),
      user: `Растение: ${plantName}`,
    });
    res.json(parseJsonArray(text));
  } catch (e) {
    sendLlmError(res, e);
  }
});

// ---------- Шаг 2: SEO-описание ----------

app.post("/api/generate-description", async (req, res) => {
  const { plantName, typeId } = req.body;
  if (!plantName) return res.status(400).json({ error: "plantName is required" });

  const prompts = getPrompts();
  const type = findType(prompts, typeId);
  const prompt = buildDescriptionPrompt(prompts, type, req.body);

  try {
    const out = await generate({ model: pickModel(req.body.model), maxTokens: 6000, user: prompt });
    const sections = parseDescription(out.text);
    // Модель не разметила разделы: отдаём текст целиком, чтобы он не пропал
    const unstructured = !Object.keys(sections).length;
    res.json({
      sections: unstructured ? { main: out.text.trim() } : sections,
      disclaimer: prompts.disclaimer,
      // Ниже то, что нужно сравнению моделей: кто писал, сколько шло и во что обошлось
      model: out.model,
      ms: out.ms,
      cost: costOf(out.model, out),
      truncated: out.truncated,
      unstructured,
    });
  } catch (e) {
    sendLlmError(res, e);
  }
});

// ---------- Поиск фото растения ----------

app.post("/api/image-search", async (req, res) => {
  const { plantName, typeId, query } = req.body;
  if (!plantName?.trim() && !query?.trim()) {
    return res.status(400).json({ error: "Нужно название растения" });
  }

  const type = findType(getPrompts(), typeId);
  try {
    const result = await searchImages({
      // Название на род, вид и сорт разбирает быстрая модель того же провайдера, что пишет тексты
      model: utilityModelFor(getSelectedModel()),
      plantName,
      typeLabel: type?.label,
      query,
    });
    res.json(result);
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "Поиск картинок не ответил", detail: e.message });
  }
});

// Прокси: внешняя картинка «пачкает» canvas, и карточку уже не выгрузить в JPG
app.post("/api/fetch-image", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: "Нужна ссылка на картинку" });
  try {
    res.json({ dataUrl: await fetchImageAsDataUrl(url) });
  } catch (e) {
    console.error("fetch-image:", e.message);
    res.status(502).json({ error: e.message });
  }
});

// Fallback: serve index.html for SPA routing
app.get("*", (req, res) => {
  res.sendFile(join(__dirname, "dist", "index.html"));
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
