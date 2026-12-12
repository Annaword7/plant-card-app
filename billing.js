// Деньги на счёте провайдера кончились или исчерпан лимит расходов.
//
// Anthropic сейчас отвечает на это 402 billing_error. Раньше то же самое приходило
// как 400 invalid_request_error, и отличить его можно только по тексту.
//
// OpenAI и Google шлют 429 и на пустой баланс, и на слишком частые запросы.
// У OpenAI причину видно по типу и коду ошибки, у Google только по тексту.
const OPENAI_BILLING = /insufficient_quota|credit_balance_exhausted|spend_limit_exceeded|usage_limit_exceeded/;

export function isBillingError(e) {
  if (e?.status === 402 || e?.error?.error?.type === "billing_error") return true;
  if (e?.status === 400 && /credit balance|usage limits/i.test(e?.message || "")) return true;
  if (e?.status !== 429) return false;
  if (e.provider === "openai") return OPENAI_BILLING.test(`${e.type} ${e.code}`);
  if (e.provider === "google") return /billing|prepay|credit/i.test(e.message || "");
  return false;
}

// Интерфейс узнаёт этот случай по code и показывает сообщение, которое не исчезает само
export const OUT_OF_MONEY = {
  code: "out_of_money",
  error: "Закончились деньги на балансе. Напишите Яне.",
};

// То же с названием провайдера: балансов теперь несколько, и пополнять нужно конкретный
export const outOfMoney = (provider) =>
  provider
    ? { ...OUT_OF_MONEY, provider, error: `Закончились деньги на балансе ${provider}. Напишите Яне.` }
    : OUT_OF_MONEY;
