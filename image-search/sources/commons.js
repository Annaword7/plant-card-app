// Викисклад. Ключ не нужен, у каждого файла есть автор, лицензия и категории.

import { getJson } from "../http.js";

const API = "https://commons.wikimedia.org/w/api.php";
const PAGE = 50; // больше за один запрос вместе с метаданными Викисклад не отдаёт

// Викимедиа просит держать не больше трёх запросов разом, а на частые отвечает 429.
// Поэтому запросы идут через очередь, а отказ повторяем после названной паузы.
const MAX_PARALLEL = 2;
const MAX_RETRIES = 2;
const MAX_WAIT = 5000;

let active = 0;
const waiting = [];

async function queued(fn) {
  if (active >= MAX_PARALLEL) await new Promise(resolve => waiting.push(resolve));
  else active++;
  try {
    return await fn();
  } finally {
    // Место отдаём следующему в очереди, не освобождая: иначе его займёт новый запрос
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function call(params) {
  const url = `${API}?${new URLSearchParams({ action: "query", format: "json", ...params })}`;
  return queued(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await getJson(url);
      } catch (e) {
        if (e.status !== 429 || attempt >= MAX_RETRIES) throw e;
        await sleep(Math.min((e.retryAfter || 2) * 1000, MAX_WAIT));
      }
    }
  });
}

const stripHtml = (s) =>
  String(s || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

// Имя файла Викисклада из любого его адреса: оригинала, миниатюры или Special:FilePath.
// По нему склеиваются дубли: один и тот же файл приходит и отсюда, и из Openverse.
const FILE_URL =
  /wikimedia\.org\/(?:wikipedia\/commons\/(?:thumb\/)?\w\/\w{2}\/|wiki\/Special:FilePath\/)([^/?#]+)/;

export function commonsFileName(url) {
  const m = FILE_URL.exec(url || "");
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).replaceAll("_", " ");
  } catch {
    return m[1].replaceAll("_", " ");
  }
}

// Special:FilePath отдаёт файл нужной ширины, а если оригинал меньше, то сам оригинал.
// Ширину берём из стандартного ряда Викимедиа (500, 960, 1280, 1920): другие она не приветствует.
export const commonsFilePath = (name, width) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=${width}`;

function toImage(page, rank) {
  const info = page.imageinfo?.[0];
  if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime || "")) return null;

  const name = page.title.replace(/^File:/, "");
  const meta = info.extmetadata || {};
  const categories = (meta.Categories?.value || "").split("|").filter(Boolean);

  return {
    id: `wm-${page.pageid}`,
    thumb: info.thumburl || commonsFilePath(name, 500),
    full: commonsFilePath(name, 1920),
    width: info.width,
    height: info.height,
    title: name.replace(/\.[a-z]+$/i, ""),
    author: stripHtml(meta.Artist?.value) || "неизвестен",
    license: stripHtml(meta.LicenseShortName?.value) || "см. страницу файла",
    sourceUrl: info.descriptionurl,
    source: "Wikimedia Commons",
    // Дальше служебное, в выдачу не попадает
    text: [name, stripHtml(meta.ImageDescription?.value), ...categories].join(" ; "),
    categories,
    // Сообщество отметило снимок как качественный или избранный
    featured: !!meta.Assessments?.value,
    png: info.mime === "image/png",
    rank,
  };
}

// Поиск по страницам файлов: название, описание и категории.
// filetype:bitmap нужен, иначе вместо фотографий приходят PDF-каталоги семян.
export async function searchCommons(query, { pages = 1 } = {}) {
  const batches = await Promise.all(
    Array.from({ length: pages }, (_, i) =>
      call({
        generator: "search",
        gsrsearch: `${query} filetype:bitmap`,
        gsrnamespace: "6",
        gsrlimit: String(PAGE),
        gsroffset: String(i * PAGE),
        prop: "imageinfo",
        iiprop: "url|size|mime|extmetadata",
        iiurlwidth: "500",
        iiextmetadatafilter: "ImageDescription|Categories|Assessments|Artist|LicenseShortName",
      })
    )
  );

  return batches
    .flatMap(data => Object.values(data?.query?.pages || {}))
    // Страницы приходят по номеру в базе, а порядок выдачи лежит в index
    .sort((a, b) => a.index - b.index)
    .map((page, i) => toImage(page, i))
    .filter(Boolean);
}
