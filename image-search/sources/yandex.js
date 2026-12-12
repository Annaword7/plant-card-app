// Яндекс Картинки через Search API в Yandex Cloud. Работает, если задан YANDEX_SEARCH_API_KEY.
//
// Ищет по любым сайтам и понимает русские названия, поэтому находит сорта, которых нет
// в открытых каталогах. Лицензию не сообщает: это фото с чужих сайтов, чаще всего
// питомников и магазинов. Каждый запрос платный, поэтому на один поиск идёт один запрос.

import { postJson } from "../http.js";

const API = "https://searchapi.api.cloud.yandex.net/v2/image/search";

// В одном месте документации предел 60 результатов на страницу, в другом 100
const PAGE = 50;
const MAX_QUERY = 400; // длиннее запрос Яндекс не принимает

export const yandexEnabled = () => !!process.env.YANDEX_SEARCH_API_KEY;

// ---------- разбор XML ----------
//
// Ответ приходит как XML внутри base64. Документация перечисляет параметры запроса,
// но не описывает теги результата, поэтому разбор терпимый: собираем все простые теги
// документа, не глядя на вложенность, и берём нужные по именам.

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, "&");

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Текст тега вместе со вложенными: в заголовке слова запроса обёрнуты в <hlword>
function textOf(xml, tag) {
  const parts = [];
  for (const m of xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi"))) {
    parts.push(unescapeXml(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim());
  }
  return parts.filter(Boolean).join(" ; ");
}

// Все теги без вложенных: имя → текст. Первое значение побеждает.
function leavesOf(xml) {
  const fields = {};
  for (const m of xml.matchAll(/<([a-z][\w-]*)(?:\s[^>]*)?>([^<]*)<\/\1>/gi)) {
    fields[m[1].toLowerCase()] ??= unescapeXml(m[2]).trim();
  }
  return fields;
}

const httpUrl = (value) => {
  if (!value) return null;
  // Яндекс иногда отдаёт адрес без протокола: //avatars.mds.yandex.net/…
  const url = value.startsWith("//") ? `https:${value}` : value;
  return /^https?:\/\//i.test(url) ? url : null;
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

let warned = false;

export function parseYandexXml(xml) {
  const plain = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text) => escapeXml(text));

  // Ошибку Яндекс кладёт в сам XML. Код 15 значит «ничего не нашлось», это не сбой.
  const error = /<error\s+code="(\d+)"[^>]*>([\s\S]*?)<\/error>/i.exec(plain);
  if (error) {
    if (error[1] === "15") return [];
    throw new Error(`Яндекс ответил ошибкой ${error[1]}: ${unescapeXml(error[2].replace(/<[^>]+>/g, "")).trim()}`);
  }

  const docs = [...plain.matchAll(/<doc(?:\s[^>]*)?>([\s\S]*?)<\/doc>/gi)].map(m => m[1]);
  const images = [];

  docs.forEach((doc, rank) => {
    const f = leavesOf(doc);
    const full = httpUrl(f["image-link"]) || httpUrl(f.url);
    const width = Number(f["original-width"] || f.width) || 0;
    const height = Number(f["original-height"] || f.height) || 0;
    if (!full || !width || !height) return;

    const page = httpUrl(f["html-link"]);
    const site = (f.domain || hostOf(page || full)).replace(/^www\./, "");
    const title = textOf(doc, "title");

    images.push({
      id: `ya-${full}`,
      thumb: httpUrl(f["thumbnail-link"]) || full,
      full,
      width,
      height,
      title: title || site,
      author: site,
      license: "лицензия не проверена",
      sourceUrl: page || full,
      source: site,
      text: [title, textOf(doc, "passage")].filter(Boolean).join(" ; "),
      // Фото из поисковика идут отдельной группой и с названием не сверяются:
      // подписи там по-русски, а порядок уже задал сам Яндекс
      web: true,
      rank,
    });
  });

  // Документы пришли, а знакомых полей в них нет: формат не тот, на который мы рассчитывали.
  // Пишем имена тегов (без содержимого), чтобы разбор можно было поправить по логу.
  if (docs.length && !images.length && !warned) {
    warned = true;
    console.error(
      "Яндекс Картинки: не удалось разобрать результаты. Теги первого документа:",
      Object.keys(leavesOf(docs[0])).join(", ") || "нет"
    );
  }
  return images;
}

// ---------- запрос ----------

export async function searchYandex(query) {
  const key = process.env.YANDEX_SEARCH_API_KEY;
  if (!key) return [];

  const data = await postJson(
    API,
    {
      query: {
        searchType: "SEARCH_TYPE_RU",
        queryText: query.slice(0, MAX_QUERY),
        familyMode: "FAMILY_MODE_MODERATE",
        page: "0",
      },
      docsOnPage: String(PAGE),
      // Каталог у ключа сервисного аккаунта Яндекс определяет сам, но можно задать явно
      ...(process.env.YANDEX_FOLDER_ID ? { folderId: process.env.YANDEX_FOLDER_ID } : {}),
    },
    { Authorization: `Api-Key ${key}` }
  ).catch(e => {
    // В тексте отказа Яндекс повторяет начало и конец ключа: в лог это не пишем
    if (e.status === 401) throw new Error("Яндекс не принял ключ: проверьте YANDEX_SEARCH_API_KEY");
    throw e;
  });

  if (!data?.rawData) return [];
  return parseYandexXml(Buffer.from(data.rawData, "base64").toString("utf8"));
}
