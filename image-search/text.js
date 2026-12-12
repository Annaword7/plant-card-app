// Сравнение названий: без регистра, диакритики, кавычек и знака гибрида.
// «Hydrangea paniculata 'Polar Bear'» и «hydrangea paniculata polar bear» дают одно и то же.

export const norm = (s) =>
  String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// Есть ли фраза в тексте целыми словами. Оба аргумента уже прошли norm().
// Теги на Flickr пишут слитно («polarbear»), поэтому фразу из нескольких слов ищем и так.
export function hasPhrase(text, phrase) {
  if (!phrase) return false;
  const padded = ` ${text} `;
  if (padded.includes(` ${phrase} `)) return true;
  return phrase.includes(" ") && padded.includes(` ${phrase.replaceAll(" ", "")} `);
}
