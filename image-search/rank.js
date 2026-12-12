// Отбор и порядок найденных фото.
//
// Источник отвечает на запрос как умеет: по «Hydrangea paniculata Polar Bear» отдаёт
// и чужой сорт, и гербарный лист, и двадцать одинаковых кадров одного автора.
// Здесь каждое фото сверяется с названием и попадает на свою ступень: сорт, вид или род.
// Ступени идут в выдачу по порядку, внутри ступени фото стоят по оценке.

import { commonsFileName } from "./sources/commons.js";
import { hasPhrase, norm } from "./text.js";

// На карточку идёт квадрат 800×800. Снимки с Flickr приходят не крупнее 1024 px
// по длинной стороне, поэтому порог ниже 800: иначе пропадает весь Flickr.
const MIN_SIDE = 600;

// Сколько очков снимает каждое уже взятое фото того же автора.
// Без этого серия из двадцати почти одинаковых кадров занимает весь экран.
const SAME_AUTHOR = 12;

// Гербарий, рисунки, марки и схемы на карточку растения не годятся
const NOT_A_PHOTO =
  /(?<!\p{L})(herbari\p{L}*|(?:type|pressed|preserved) specimens?|illustrat\p{L}*|drawings?|watercolou?rs?|paintings?|engravings?|lithograph\p{L}*|woodcuts?|botanical magazine|stamps?|postage|maps?|diagrams?|charts?|logos?|pomological|microscop\p{L}*|гербари\p{L}*|рисун\p{L}*|иллюстрац\p{L}*|почтов\p{L}*)(?!\p{L})/u;

// Название в кавычках в заголовке: так подписывают сорт.
// Апостроф внутри слова кавычку не закрывает: 'Stark's Earliest'.
const QUOTED = /(?:^|[\s(,])['‘“"«„](?:[^'‘’“”"«»„]|['’](?=\p{L})){2,40}['’”"»](?=$|[\s),.;:!?-])/u;

// Всё, что известно о фото: подпись и теги. Подписи верим больше.
const withTags = (img) => norm(`${img.text} ; ${(img.tags || []).join(" ; ")}`);

// ---------- оценка, общая для всех ----------

function quality(img) {
  const side = Math.min(img.width, img.height);
  let score = side >= 1600 ? 10 : side >= 1000 ? 6 : side >= 800 ? 3 : 0;

  // Панорама: в квадрат карточки попадёт только середина
  if (Math.max(img.width, img.height) / side > 2) score -= 15;
  if (NOT_A_PHOTO.test(withTags(img))) score -= 60;
  // PNG на Викискладе чаще схема или скан, чем снимок
  if (img.png) score -= 5;
  if (img.featured) score += 15;
  if (img.curated) score += 10;
  score += Math.min(img.faves || 0, 5) * 2;
  // Источник тоже ранжирует: чем ниже фото в его выдаче, тем меньше оно подходит
  score -= Math.min(img.rank || 0, 40) * 0.5;
  return score;
}

// ---------- сверка с названием растения ----------

// Ступени для растения, от точной к общей. Сорта или вида в названии может не быть.
export function plantTiers(plant) {
  // Гибридный вид показываем со знаком: Fragaria × ananassa
  const species = [plant.genus, plant.hybrid && "×", plant.species].filter(Boolean).join(" ");
  return [
    plant.cultivar && { level: "cultivar", term: plant.cultivar },
    plant.species && { level: "species", term: species },
    { level: "genus", term: plant.genus },
  ].filter(Boolean);
}

// Возвращает функцию: фото → { tier, bonus } или null, если растение на фото другое.
export function plantJudge(plant, tiers) {
  const genus = norm(plant.genus);
  const epithet = norm(plant.species);
  const english = norm(plant.english);
  const latin = [genus, epithet].filter(Boolean).join(" ");
  const names = [plant.cultivar, ...plant.aliases].map(norm).filter(Boolean);
  const tierOf = (level) => tiers.findIndex(t => t.level === level);

  // Слова, по которым понятно, что речь о нашей культуре: «malus», «apple», «apples»
  const crop = [genus, english, english && `${english}s`].filter(Boolean);
  const isCrop = (text) => crop.some(word => hasPhrase(text, word));
  const isNamed = (text) => names.some(name => hasPhrase(text, name));

  return (img) => {
    const caption = norm(img.text);
    const text = withTags(img);
    const title = norm(img.title);

    // Фото из поисковика: своя группа, порядок задал сам поисковик. Сверять нечем: подписи
    // по-русски. Но латинское название сорта в подписи всё же поднимает фото выше.
    if (img.web) return { tier: tierOf("web"), bonus: names.length && isNamed(caption) ? 10 : 0 };

    // Сорт должен стоять в подписи. Тегов мало: «albion» и «strawberry» рядом
    // оказались клубничным фестивалем в городе Албион, а не сортом Albion.
    if (names.length && isNamed(caption) && isCrop(text)) {
      let bonus = 0;
      // Сорт в заголовке надёжнее, чем упоминание где-то в длинном описании
      if (isNamed(title)) bonus += 20;
      // Кто-то положил файл в категорию сорта: «Thuja occidentalis 'Smaragd'»
      if (img.categories?.some(c => isNamed(norm(c)) && isCrop(norm(c)))) bonus += 15;
      return { tier: tierOf("cultivar"), bonus };
    }

    // Вид пишут и сокращённо: «H. paniculata»
    const sameSpecies =
      epithet && hasPhrase(text, epithet) && (hasPhrase(text, genus) || hasPhrase(text, `${genus[0]} ${epithet}`));
    const level =
      epithet && (sameSpecies || img.trusted === "species") ? "species"
      : isCrop(text) || img.trusted ? "genus"
      : null;
    if (!level) return null;

    let bonus = hasPhrase(title, latin) ? 10 : 0;
    // Искали сорт, а в заголовке в кавычках стоит другой: вид тот же, но растение выглядит иначе
    if (names.length && QUOTED.test(img.title)) bonus -= 40;
    return { tier: tierOf(level), bonus };
  };
}

// ---------- запрос, набранный вручную ----------

// Человек сам написал, что искать, поэтому источнику верим: ступень фото задаёт запрос,
// которым оно найдено (img.found). Очки добавляем за слова запроса в заголовке и подписи.
export function literalJudge(tiers) {
  return (img) => {
    if (img.web) return { tier: tiers.findIndex(t => t.level === "web"), bonus: 0 };
    // Ступени добавляются по ходу поиска, поэтому слова берём каждый раз заново
    const wanted = norm(tiers[img.found]?.term).split(" ").filter(Boolean);
    if (!wanted.length) return null;
    const share = (text) => wanted.filter(w => hasPhrase(text, w)).length / wanted.length;
    return { tier: img.found, bonus: share(norm(img.title)) * 20 + share(withTags(img)) * 10 };
  };
}

// ---------- дубли ----------

// Один файл приходит разными путями: из Викисклада и из Openverse, по сорту и по виду.
// Оставляем первый, но не теряем то, что знает о файле второй.
function dedupe(images) {
  const byKey = new Map();
  for (const img of images) {
    const commonsFile = commonsFileName(img.full);
    // У открытых каталогов параметры в адресе задают только размер. На обычных сайтах
    // в них бывает сама картинка (image.php?id=5), поэтому там адрес берём целиком.
    const key = commonsFile
      ? `commons:${commonsFile.toLowerCase()}`
      : (img.web ? img.full : img.full.split("?")[0]).toLowerCase();

    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...img });
      continue;
    }
    // Тот же файл есть и в открытом каталоге, и в выдаче поисковика. Оставляем
    // запись каталога: у неё есть автор с лицензией, и место ей в общих группах.
    if (img.web) continue;
    if (prev.web) {
      byKey.set(key, { ...img });
      continue;
    }
    prev.text = `${prev.text} ; ${img.text}`;
    if (img.tags) prev.tags = [...(prev.tags || []), ...img.tags];
    prev.rank = Math.min(prev.rank ?? Infinity, img.rank ?? Infinity);
    prev.found = Math.min(prev.found ?? Infinity, img.found ?? Infinity);
    prev.trusted ||= img.trusted;
    prev.curated ||= img.curated;
    prev.categories ||= img.categories;
    prev.featured ||= img.featured;
  }
  return [...byKey.values()];
}

// ---------- разнообразие ----------

// Каждый раз берём лучшее из оставшихся, но с вычетом за уже взятые фото того же автора
function spread(images) {
  const left = [...images];
  const taken = new Map();
  const out = [];

  // Неизвестных авторов за одного человека не считаем
  const authorOf = (img) =>
    img.author === "неизвестен" ? img.id : `${img.source}|${img.author}`.toLowerCase();

  while (left.length) {
    let best = 0;
    let bestScore = -Infinity;
    left.forEach((img, i) => {
      const score = img.score - SAME_AUTHOR * (taken.get(authorOf(img)) || 0);
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
    const [img] = left.splice(best, 1);
    taken.set(authorOf(img), (taken.get(authorOf(img)) || 0) + 1);
    out.push(img);
  }
  return out;
}

// ---------- сборка выдачи ----------

// Служебные поля (text, rank, score и прочие) наружу не отдаём
const toPublic = ({ id, thumb, full, width, height, title, author, license, sourceUrl, source }) => ({
  id, thumb, full, width, height, title, author, license, sourceUrl, source,
});

// Возвращает группы по ступеням: [{ level, term, images }]. Пустые ступени пропускаются.
// limit общий на всю выдачу: сначала она заполняется точными совпадениями.
// Ступень со своим cap в общий лимит не входит: иначе шестьдесят фото сорта из открытых
// каталогов вытеснили бы выдачу поисковика целиком.
export function rankImages(candidates, tiers, judge, limit) {
  const usable = candidates.filter(
    img => img.full && Math.min(img.width || 0, img.height || 0) >= MIN_SIDE
  );

  const buckets = tiers.map(() => []);
  for (const img of dedupe(usable)) {
    const verdict = judge(img);
    if (!verdict || !buckets[verdict.tier]) continue;
    buckets[verdict.tier].push({ ...img, score: quality(img) + verdict.bonus });
  }

  let room = limit;
  return tiers
    .map(({ cap, ...tier }, i) => {
      const images = spread(buckets[i]).slice(0, cap ?? room).map(toPublic);
      if (cap == null) room -= images.length;
      return { ...tier, images };
    })
    .filter(group => group.images.length);
}
