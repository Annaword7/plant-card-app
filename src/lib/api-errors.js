import { toast } from "sonner";

const OUT_OF_MONEY_TOAST = "out-of-money";

// Ошибка из ответа сервера. Кончившийся баланс сервер помечает кодом out_of_money
export function apiError(data, fallback) {
  const e = new Error(data?.error || fallback);
  e.outOfMoney = data?.code === "out_of_money";
  // Чей баланс кончился: Anthropic, OpenAI или Google
  e.provider = data?.provider;
  return e;
}

// Висит, пока не закроют: обычный тост исчезает за несколько секунд,
// а без денег не работает ничего, и это сообщение пропустить нельзя
export function notifyOutOfMoney(provider) {
  toast.error(provider ? `Закончились деньги на балансе ${provider}` : "Закончились деньги на балансе", {
    id: OUT_OF_MONEY_TOAST,
    description: provider
      ? "Напишите Яне, чтобы пополнить. Модели других компаний это не затрагивает."
      : "Напишите Яне, чтобы пополнить.",
    duration: Infinity,
    closeButton: true,
  });
}

// Запрос к модели прошёл, значит баланс пополнили или модель сменили, и сообщение устарело
export const clearOutOfMoney = () => toast.dismiss(OUT_OF_MONEY_TOAST);

export function toastError(title, e) {
  if (e.outOfMoney) notifyOutOfMoney(e.provider);
  else toast.error(title, { description: e.message });
}
