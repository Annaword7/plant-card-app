// Поиск фотографий растения по названию.
//
// Модель разбирает название на род, вид и сорт ([image-search/plant.js]). По этим частям
// идём в источники: Викисклад, Openverse и iNaturalist работают без ключей и отдают
// автора с лицензией, Google Images подключается, если заданы GOOGLE_CSE_KEY и GOOGLE_CSE_CX.
// Найденное сверяется с названием и раскладывается по ступеням: сначала фото самого
// сорта, потом вида, потом рода ([image-search/rank.js]).
//
// Яндекс Картинки подключаются ключом YANDEX_SEARCH_API_KEY и ищут по названию как есть,
// по-русски. Их выдача идёт отдельной группой: это фото с чужих сайтов без лицензии.

import { displayName, latinName, resolvePlant } from "./image-search/plant.js";
import { literalJudge, plantJudge, plantTiers, rankImages } from "./image-search/rank.js";
import { searchCommons } from "./image-search/sources/commons.js";
import { searchGoogle } from "./image-search/sources/google.js";
import { searchINaturalist } from "./image-search/sources/inaturalist.js";
import { searchOpenverse } from "./image-search/sources/openverse.js";
import { searchYandex, yandexEnabled } from "./image-search/sources/yandex.js";

export { fetchImageAsDataUrl } from "./image-search/proxy.js";

const LIMIT = 60;   // сколько фото отдаём в выдачу
const WEB_LIMIT = 30; // сколько фото показываем из поисковика, сверх общего лимита
const ENOUGH = 24;  // если точных совпадений меньше, добираем более общими
const SOURCE_DEADLINE = 7000; // дольше одного источника не ждём

// Повторное открытие окна не должно заново ходить по источникам:
// у Openverse тысяча анонимных запросов в сутки, а запрос к Яндексу платный
const CACHE_TTL = 30 * 60 * 1000;
// Выдачу, в которой не ответил кто-то из источников, держим недолго: он может вернуться.
// Совсем не хранить нельзя: сломанный надолго источник заставил бы каждый раз искать заново.
const CACHE_TTL_PARTIAL = 5 * 60 * 1000;
const MAX_CACHED = 100;
const cache = new Map();

const count = (groups) => groups.reduce((sum, group) => sum + group.images.length, 0);

// Один медленный источник не должен держать всю выдачу
function withDeadline(task) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`не уложился в ${SOURCE_DEADLINE / 1000} с`)), SOURCE_DEADLINE);
  });
  return Promise.race([task, late]).finally(() => clearTimeout(timer));
}

// Источники отвечают независимо: упавший не должен ронять весь поиск.
// Отказ отмечаем в state: неполную выдачу потом храним в кэше недолго.
async function gather(tasks, state) {
  const settled = await Promise.allSettled(tasks.map(withDeadline));
  const images = [];
  for (const task of settled) {
    if (task.status === "fulfilled") {
      images.push(...task.value);
      state.answered++;
    } else {
      state.failed++;
      console.error("Источник фото не ответил:", task.reason?.message);
    }
  }
  return images;
}

// Группа поисковика стоит сразу за самой точной ступенью. Название сорта он находит
// лучше, чем открытые каталоги вид, но фото из каталога с лицензией всё же надёжнее.
const withWebTier = (tiers, term) =>
  yandexEnabled() ? [tiers[0], { level: "web", term, cap: WEB_LIMIT }, ...tiers.slice(1)] : tiers;

// ---------- поиск по разобранному названию ----------

// name: название, как его набрал человек. По нему ищет Яндекс: русский он понимает лучше латыни.
async function searchByPlant(plant, name, state) {
  const { genus, species, cultivar, aliases, english } = plant;
  const latin = latinName(plant);
  const tiers = withWebTier(plantTiers(plant), name);
  const judge = plantJudge(plant, tiers);

  const tasks = [];
  if (cultivar) {
    // Сорт в кавычках: «Polar Bear» должен стоять в подписи целиком, а не по одному слову
    for (const name of [cultivar, ...aliases.slice(0, 2)]) tasks.push(searchCommons(`${genus} "${name}"`));
    // Плодовые чаще подписывают обиходно: «Antonovka apple», без латыни
    if (english) tasks.push(searchCommons(`"${cultivar}" ${english}`));

    tasks.push(searchOpenverse(`${genus} ${cultivar}`, { pages: 2 }));
    if (english) tasks.push(searchOpenverse(`${cultivar} ${english}`));
    if (aliases.length) tasks.push(searchOpenverse(`${genus} ${aliases[0]}`));

    tasks.push(searchGoogle(`${latin} "${cultivar}"`, { pages: 2 }));
  }
  if (species) {
    tasks.push(searchCommons(latin, { pages: cultivar ? 1 : 2 }));
    tasks.push(searchOpenverse(latin, { pages: 2 }));
    tasks.push(searchINaturalist(latin, "species"));
    // Когда есть сорт, Google уже спросили про него: дневной лимит там маленький
    if (!cultivar) tasks.push(searchGoogle(latin, { pages: 2 }));
  }
  // Яндекс идёт последним: если он найдёт файл из открытого каталога, останется запись каталога
  tasks.push(searchYandex(name));

  const images = await gather(tasks, state);
  let groups = rankImages(images, tiers, judge, LIMIT);

  // Редкий сорт редкого вида: добираем фотографиями рода
  if (count(groups) < ENOUGH) {
    images.push(
      ...(await gather(
        [
          searchCommons(genus),
          searchOpenverse(genus),
          searchINaturalist(genus, "genus"),
          ...(species ? [] : [searchGoogle(genus)]),
        ],
        state
      ))
    );
    groups = rankImages(images, tiers, judge, LIMIT);
  }
  return groups;
}

// ---------- поиск по запросу как есть ----------

// Если по запросу нашлось мало, пробуем его начало: первые два слова, затем одно.
// В латинском названии это вид и род.
const broaden = (query) => {
  const words = query.split(/\s+/).filter(Boolean);
  return [words.slice(0, 2).join(" "), words[0]].filter((q, i, all) => q !== query && all.indexOf(q) === i);
};

async function searchLiteral(query, state) {
  const tiers = withWebTier([{ level: "query", term: query }], query);
  const judge = literalJudge(tiers);

  // found запоминает, каким запросом фото найдено: по нему оно попадёт на свою ступень
  const ask = (term, found, pages) =>
    [searchCommons(term, { pages }), searchOpenverse(term, { pages }), searchGoogle(term, { pages })].map(
      task => task.then(list => list.map(img => ({ ...img, found })))
    );

  const images = await gather([...ask(query, 0, 2), searchYandex(query)], state);
  let groups = rankImages(images, tiers, judge, LIMIT);

  for (const term of broaden(query)) {
    if (count(groups) >= ENOUGH) break;
    tiers.push({ level: "related", term });
    images.push(...(await gather(ask(term, tiers.length - 1, 1), state)));
    groups = rankImages(images, tiers, judge, LIMIT);
  }
  return groups;
}

// ---------- общий вход ----------

// Возвращает { name, cultivar, groups, outOfMoney }.
// groups: [{ level, term, images }], от точных совпадений к общим. level у разобранного
// названия: cultivar, species, genus; у запроса как есть: query и related.
// name: по чему искали. cultivar: сорт, если он был в названии.
export async function searchImages({ model, plantName, typeLabel, query }) {
  const typed = query?.trim();
  const name = typed || plantName.trim();
  // Запрос латиницей ищем как есть: человек сам написал, что хочет увидеть.
  // Русское название источники не поймут, его сначала разбирает модель.
  const literal = !!typed && !/[а-яё]/i.test(typed);

  const key = `${literal ? "query" : "plant"}|${name.toLowerCase()}|${typeLabel || ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return hit.result;

  const { plant, outOfMoney } = literal
    ? { plant: null, outOfMoney: false }
    : await resolvePlant(model, name, typeLabel);

  const state = { answered: 0, failed: 0 };
  const groups = plant ? await searchByPlant(plant, name, state) : await searchLiteral(name, state);
  if (!state.answered) throw new Error("Ни один источник фото не ответил");

  const result = {
    name: plant ? displayName(plant) : name,
    cultivar: plant?.cultivar || null,
    groups,
    outOfMoney,
  };

  // Если модель не разобрала название, ответ не запоминаем: в следующий раз она может ответить
  if (literal || plant) {
    cache.delete(key);
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    cache.set(key, { until: Date.now() + (state.failed ? CACHE_TTL_PARTIAL : CACHE_TTL), result });
  }
  return result;
}
