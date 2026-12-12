// Картинка с чужого домена «пачкает» canvas, и выгрузить карточку в JPG уже нельзя.
// Поэтому выбранное фото скачивает сервер и отдаёт data-URL.

import { TIMEOUT, UA } from "./http.js";

const PRIVATE_HOST =
  /^(localhost|127\.|0\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;

const MAX_BYTES = 15 * 1024 * 1024;

export async function fetchImageAsDataUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Некорректная ссылка");
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error("Поддерживаются только http и https");
  if (PRIVATE_HOST.test(url.hostname)) throw new Error("Недопустимый адрес");

  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`Источник ответил ${res.status}`);

  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error("По ссылке не картинка");

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) throw new Error("Файл больше 15 МБ");

  return `data:${type.split(";")[0]};base64,${buffer.toString("base64")}`;
}
