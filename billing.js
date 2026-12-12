// Деньги на счёте Anthropic кончились или исчерпан месячный лимит расходов.
// Сейчас API отвечает на это 402 billing_error. Раньше то же самое приходило
// как 400 invalid_request_error, и отличить его можно только по тексту.
export function isBillingError(e) {
  if (e?.status === 402 || e?.error?.error?.type === "billing_error") return true;
  return e?.status === 400 && /credit balance|usage limits/i.test(e?.message || "");
}

// Интерфейс узнаёт этот случай по code и показывает сообщение, которое не исчезает само
export const OUT_OF_MONEY = {
  code: "out_of_money",
  error: "Закончились деньги на балансе. Напишите Яне.",
};
