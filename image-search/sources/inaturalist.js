// iNaturalist: наблюдения растений в природе. Сортов здесь нет, зато вид и род
// определены людьми, а не угаданы по словам в подписи. Ключ не нужен.

import { getJson } from "../http.js";
import { norm } from "../text.js";

const API = "https://api.inaturalist.org/v1";

// Все лицензии Creative Commons. Фото без лицензии («все права защищены») не берём.
const LICENSES = "cc0,cc-by,cc-by-sa,cc-by-nd,cc-by-nc,cc-by-nc-sa,cc-by-nc-nd";

// cc-by-nc-sa → CC BY-NC-SA
const licenseName = (code) => (code === "cc0" ? "CC0" : code.toUpperCase().replace("-", " "));

// «(c) Marco Mussita, some rights reserved (CC BY)» → «Marco Mussita»
function authorOf(photo, user) {
  const fromText =
    /^\(c\)\s*(.+?),\s*(?:some|all) rights/i.exec(photo.attribution || "")?.[1] ||
    /uploaded by\s+(.+)$/i.exec(photo.attribution || "")?.[1];
  return user?.name || user?.login || fromText || "неизвестен";
}

function toImage(photo, { taxon, level, user, sourceUrl, faves = 0, curated = false, rank }) {
  const size = photo.original_dimensions;
  if (!photo.url || !photo.license_code || !size) return null;

  // В адресе зашит размер: square 75 px, medium 500 px, original до 2048 px
  const sized = (name) => photo.url.replace(/\/square\./, `/${name}.`);

  return {
    id: `inat-${photo.id}`,
    thumb: sized("medium"),
    full: sized("original"),
    width: size.width,
    height: size.height,
    title: taxon.name,
    author: authorOf(photo, user),
    license: licenseName(photo.license_code),
    sourceUrl: sourceUrl || `https://www.inaturalist.org/photos/${photo.id}`,
    source: "iNaturalist",
    text: taxon.name,
    // Таксон определили люди, сверять подпись с названием не нужно
    trusted: level,
    curated,
    faves,
    rank,
  };
}

// level: "species" или "genus", смотря что ищем
export async function searchINaturalist(latin, level) {
  const found = await getJson(
    `${API}/taxa?${new URLSearchParams({
      q: latin,
      rank: level === "genus" ? "genus" : "species,hybrid",
      iconic_taxa: "Plantae",
      per_page: "10",
    })}`
  );
  // Поиск ищет и по обиходным названиям: на «Rosa» отвечает ещё и клевером.
  // Берём только точное совпадение латинского имени.
  const taxon = (found.results || []).find(t => norm(t.name) === norm(latin));
  if (!taxon) return [];

  const [details, observations] = await Promise.allSettled([
    getJson(`${API}/taxa/${taxon.id}`),
    getJson(
      `${API}/observations?${new URLSearchParams({
        taxon_id: String(taxon.id),
        photos: "true",
        quality_grade: "research",
        photo_license: LICENSES,
        order_by: "votes",
        per_page: "40",
      })}`
    ),
  ]);
  if (details.status === "rejected" && observations.status === "rejected") throw observations.reason;

  const images = [];

  // Фото, которыми сообщество иллюстрирует сам таксон: самые показательные
  const chosen = details.value?.results?.[0]?.taxon_photos || [];
  chosen.forEach(({ photo }, rank) => {
    images.push(toImage(photo, { taxon, level, curated: true, rank }));
  });

  // Наблюдения, которым чаще ставили «нравится». Из каждого берём первый кадр.
  (observations.value?.results || []).forEach((obs, rank) => {
    const photo = obs.photos?.[0];
    if (!photo) return;
    images.push(
      toImage(photo, { taxon, level, user: obs.user, sourceUrl: obs.uri, faves: obs.faves_count, rank })
    );
  });

  return images.filter(Boolean);
}
