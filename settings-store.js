// Общие настройки сервиса. Пока одна: какая модель пишет тексты.
// Лежат в settings.json рядом с prompts.json, то есть на том же томе Railway.

import { existsSync, readFileSync, renameSync, writeFileSync } from "fs";
import { findModel, isAvailable } from "./llm.js";
import { DEFAULT_MODEL, MODELS } from "./models.js";
import { dataFile } from "./prompts-store.js";

const FILE = dataFile("settings.json");

// Если диск недоступен, выбор живёт в памяти до перезапуска
let memory = {};

function read() {
  if (!FILE || !existsSync(FILE)) return memory;
  try {
    return JSON.parse(readFileSync(FILE, "utf8"));
  } catch (e) {
    console.error("Не удалось прочитать settings.json:", e.message);
    return memory;
  }
}

function write(data) {
  memory = data;
  if (!FILE) return;
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmp, FILE);
}

const usable = (id) => {
  const model = findModel(id);
  return !!model && isAvailable(model.provider);
};

// Сохранённая модель, если она ещё в каталоге и её провайдер подключён.
// Иначе прежняя модель сервиса, а без её ключа первая из доступных.
export function getSelectedModel() {
  const saved = read().model;
  if (usable(saved)) return saved;
  if (usable(DEFAULT_MODEL)) return DEFAULT_MODEL;
  return MODELS.find(m => isAvailable(m.provider))?.id || DEFAULT_MODEL;
}

export function saveSelectedModel(id) {
  write({ ...read(), model: id });
}
