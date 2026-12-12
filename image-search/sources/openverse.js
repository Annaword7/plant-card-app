// Openverse: каталог открытых фото, главным образом с Flickr. Ключ не нужен,
// но анонимных запросов тысяча в сутки, поэтому лишние страницы не спрашиваем.

import { getJson } from "../http.js";
import { commonsFileName, commonsFilePath } from "./commons.js";

const API = "https://api.openverse.org/v1/images/";
const PAGE = 20; // больше анонимным запросам Openverse не отдаёт (отвечает 401)

// Openverse отдаёт машинные имена источников, приводим к читаемым
const SOURCE_NAMES = {
  flickr: "Flickr",
  wikimedia: "Wikimedia Commons",
  rawpixel: "Rawpixel",
  stocksnap: "StockSnap",
  smithsonian_gardens: "Smithsonian Gardens",
  inaturalist: "iNaturalist",
  geographorguk: "Geograph",
  floraon: "Flora-On",
};

// Музеи, библиотеки и архивы: там гербарные листы, гравюры и муляжи, а не снимки растений
const NOT_PHOTOS = /museum|europeana|bio_diversity|nypl|rijks|^met$|^smk$|smithsonian_(?!gardens)|phylopic|svgsilh|thingiverse|sketchfab/;

function licenseName({ license, license_version: version }) {
  if (!license) return "см. страницу файла";
  if (license === "pdm") return "Public Domain";
  if (license === "cc0") return "CC0";
  return ["CC", license.toUpperCase(), version].filter(Boolean).join(" ");
}

// У Flickr размер зашит в имя файла: _b это 1024 px по длинной стороне, _w это 400 px.
// Свои превью Openverse отдаёт через прокси, который часто отвечает 424.
const flickrThumb = (url) =>
  /^https:\/\/live\.staticflickr\.com\/.+_b\.jpg$/.test(url) ? url.replace(/_b\.jpg$/, "_w.jpg") : null;

function toImage(r, rank) {
  if (!r.url || NOT_PHOTOS.test(r.source || "")) return null;
  const commonsFile = commonsFileName(r.url);

  return {
    id: `ov-${r.id}`,
    thumb: commonsFile ? commonsFilePath(commonsFile, 500) : flickrThumb(r.url) || r.thumbnail || r.url,
    full: commonsFile ? commonsFilePath(commonsFile, 1920) : r.url,
    width: r.width || 0,
    height: r.height || 0,
    title: r.title || "",
    author: r.creator || "неизвестен",
    license: licenseName(r),
    sourceUrl: r.foreign_landing_url || r.url,
    source: SOURCE_NAMES[r.source] || r.source || "Openverse",
    // Автора в текст не кладём: фотограф по имени Rosa сошёл бы за род
    text: r.title || "",
    // Теги отдельно: им веры меньше, чем заголовку
    tags: (r.tags || []).map(tag => tag.name).filter(Boolean),
    rank,
  };
}

const fetchPage = (query, page) =>
  getJson(
    `${API}?${new URLSearchParams({
      q: query,
      page: String(page),
      page_size: String(PAGE),
      mature: "false",
      // Викисклад спрашиваем напрямую, а здесь его файлы заняли бы почти всю страницу
      excluded_source: "wikimedia",
    })}`
  );

export async function searchOpenverse(query, { pages = 1 } = {}) {
  const first = await fetchPage(query, 1);
  const results = [...(first.results || [])];

  const last = Math.min(pages, first.page_count || 1);
  const rest = await Promise.allSettled(
    Array.from({ length: Math.max(last - 1, 0) }, (_, i) => fetchPage(query, i + 2))
  );
  for (const page of rest) {
    if (page.status === "fulfilled") results.push(...(page.value.results || []));
  }

  return results.map(toImage).filter(Boolean);
}
