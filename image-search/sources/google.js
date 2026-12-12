// Google Images через Custom Search. Работает, только если в окружении заданы
// GOOGLE_CSE_KEY и GOOGLE_CSE_CX. Находит редкие сорта, но лицензию не сообщает.

import { getJson } from "../http.js";

const API = "https://www.googleapis.com/customsearch/v1";
const PAGE = 10; // больше за один запрос Google не отдаёт

const fetchPage = (key, cx, query, page) =>
  getJson(
    `${API}?${new URLSearchParams({
      key, cx, q: query,
      searchType: "image", imgType: "photo", imgSize: "xlarge", safe: "active",
      num: String(PAGE),
      start: String(page * PAGE + 1),
    })}`
  );

// Каждая страница идёт в счёт дневного лимита Google (бесплатно 100 запросов в сутки)
export async function searchGoogle(query, { pages = 1 } = {}) {
  const key = process.env.GOOGLE_CSE_KEY;
  const cx = process.env.GOOGLE_CSE_CX;
  if (!key || !cx) return [];

  const batches = await Promise.all(
    Array.from({ length: pages }, (_, page) => fetchPage(key, cx, query, page))
  );

  return batches
    .flatMap(data => data?.items || [])
    .filter(item => item.link && item.image)
    .map((item, rank) => ({
      id: `g-${item.link}`,
      thumb: item.image.thumbnailLink,
      full: item.link,
      width: item.image.width || 0,
      height: item.image.height || 0,
      title: item.title || "",
      author: item.displayLink,
      license: "лицензия не проверена",
      sourceUrl: item.image.contextLink || item.link,
      source: item.displayLink,
      text: [item.title, item.snippet].filter(Boolean).join(" ; "),
      rank,
    }));
}
