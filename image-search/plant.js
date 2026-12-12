// Название растения → род, вид и сорт латиницей.
//
// Русские названия сортов поиск по картинкам почти не находит. Одной строки на латыни
// тоже мало: каждому источнику нужен свой запрос, а найденное потом надо сверить
// с сортом. Поэтому модель возвращает название по частям.

import { isBillingError } from "../billing.js";
import { generate } from "../llm.js";
import { norm } from "./text.js";

const SYSTEM = `Ты ботаник. По названию растения верни ТОЛЬКО JSON-объект, без пояснений и без markdown:

{"genus": "...", "species": "...", "cultivar": "...", "aliases": ["..."], "english": "..."}

- genus: род на латыни ("Hydrangea").
- species: видовой эпитет на латыни строчными ("paniculata"), для гибридного вида со знаком × ("× ananassa"). Пустая строка, если у сорта нет одного вида: садовые розы, гибридные лилии, клематисы.
- cultivar: название сорта латиницей без кавычек, как его пишут в питомниках ("Polar Bear", "Smaragd"). Сорта с русскими названиями транслитерируй ("Antonovka"). Пустая строка, если сорта в названии нет.
- aliases: до трёх других названий этого же сорта, которыми его подписывают на фотографиях: торговое название, английский вариант, другое написание. Пустой массив, если не уверен. Не выдумывай.
- english: обиходное английское название культуры строчными, одно-три слова ("apple", "panicle hydrangea", "rose").

Примеры:
Гортензия метельчатая Polar Bear → {"genus":"Hydrangea","species":"paniculata","cultivar":"Polar Bear","aliases":[],"english":"panicle hydrangea"}
Туя западная Смарагд → {"genus":"Thuja","species":"occidentalis","cultivar":"Smaragd","aliases":["Emerald Green","Emerald"],"english":"arborvitae"}
Яблоня Белый налив → {"genus":"Malus","species":"domestica","cultivar":"Bely Naliv","aliases":["White Transparent","Papirovka"],"english":"apple"}
Роза Вестерленд → {"genus":"Rosa","species":"","cultivar":"Westerland","aliases":[],"english":"rose"}
Ель колючая → {"genus":"Picea","species":"pungens","cultivar":"","aliases":[],"english":"blue spruce"}`;

const MAX_CACHED = 200;
const cache = new Map();

const LATIN_WORD = /^[A-Za-z][A-Za-z-]+$/;
const HYBRID_SIGN = /^[×x]\s+/i;

// Кавычки вокруг названия убираем, апостроф внутри («Jeanne d'Arc») оставляем
const clean = (v) =>
  typeof v === "string"
    ? v.replace(/"/g, "").replace(/^['‘’“”«»\s]+|['‘’“”«»\s]+$/g, "").replace(/\s+/g, " ")
    : "";

// Ответ модели приводим к одному виду. null, если рода нет: искать тогда не по чему.
export function toPlant(raw) {
  const genus = clean(raw?.genus);
  if (!LATIN_WORD.test(genus)) return null;

  const speciesRaw = clean(raw.species);
  const species = speciesRaw.replace(HYBRID_SIGN, "").toLowerCase();
  const cultivar = clean(raw.cultivar);

  const seen = new Set([norm(cultivar)]);
  const aliases = [];
  for (const alias of Array.isArray(raw.aliases) ? raw.aliases.map(clean) : []) {
    const key = norm(alias);
    // Короткие названия вроде «Red» совпадают с чем попало
    if (!cultivar || key.length < 4 || seen.has(key)) continue;
    seen.add(key);
    aliases.push(alias);
  }

  return {
    genus: genus[0].toUpperCase() + genus.slice(1).toLowerCase(),
    species: LATIN_WORD.test(species) ? species : "",
    hybrid: HYBRID_SIGN.test(speciesRaw),
    cultivar,
    aliases: aliases.slice(0, 3),
    english: clean(raw.english).toLowerCase(),
  };
}

// «Hydrangea paniculata»: так вид пишут в запросах
export const latinName = ({ genus, species }) => [genus, species].filter(Boolean).join(" ");

// «Hydrangea paniculata 'Polar Bear'»: так название показываем человеку
export const displayName = ({ genus, species, hybrid, cultivar }) =>
  [genus, species && (hybrid ? `× ${species}` : species), cultivar && `'${cultivar}'`]
    .filter(Boolean)
    .join(" ");

// Возвращает { plant, outOfMoney }. plant равен null, если модель не ответила
// или ответила не тем: поиск тогда идёт по названию как есть.
export async function resolvePlant(model, name, typeLabel) {
  const key = `${name.toLowerCase()}|${typeLabel || ""}`;
  if (cache.has(key)) return { plant: cache.get(key), outOfMoney: false };

  try {
    const { text } = await generate({
      model,
      maxTokens: 300,
      system: SYSTEM,
      user: `Растение: ${name}\nТип: ${typeLabel || "—"}`,
    });
    // Модели иногда оборачивают JSON в ```json или добавляют пару слов вокруг
    const plant = toPlant(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)));
    if (!plant) throw new Error(`в ответе нет рода: ${text.slice(0, 120)}`);

    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    cache.set(key, plant);
    return { plant, outOfMoney: false };
  } catch (e) {
    console.error("Не удалось разобрать название растения:", e.message);
    // Поиск продолжаем по названию как есть, но о кончившемся балансе сообщаем
    return { plant: null, outOfMoney: isBillingError(e) };
  }
}
