// Общий HTTP для источников фото: один User-Agent и один таймаут на всех.

// Викимедиа просит называть себя и оставлять контакт: безымянным клиентам
// она даёт 10 запросов в минуту вместо 200
export const UA = "plant-card-app/1.0 (https://rozarugoza.ru)";
export const TIMEOUT = 15000;

export class HttpError extends Error {
  // detail: что источник сам написал об ошибке, если написал
  constructor(res, detail = "") {
    super([`${res.status} ${res.statusText}`.trim(), detail].filter(Boolean).join(": "));
    this.status = res.status;
    // Сколько секунд источник просит подождать перед повтором
    this.retryAfter = Number(res.headers.get("retry-after")) || 0;
  }
}

export async function getJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new HttpError(res);
  return res.json();
}

export async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) {
    // Причину отказа (нет прав, неверный ключ) сервис пишет в message
    const detail = await res.json().then(data => data?.message, () => "");
    throw new HttpError(res, String(detail || "").slice(0, 200));
  }
  return res.json();
}
