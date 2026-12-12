import { toast } from "sonner";

const OUT_OF_MONEY_TOAST = "out-of-money";

// Ошибка из ответа сервера. Кончившийся баланс сервер помечает кодом out_of_money
export function apiError(data, fallback) {
  const e = new Error(data?.error || fallback);
  e.outOfMoney = data?.code === "out_of_money";
  return e;
}

// Висит, пока не закроют: обычный тост исчезает за несколько секунд,
// а без денег не работает ничего, и это сообщение пропустить нельзя
export function notifyOutOfMoney() {
  toast.error("Закончились деньги на балансе", {
    id: OUT_OF_MONEY_TOAST,
    description: "Напишите Яне, чтобы пополнить.",
    duration: Infinity,
    closeButton: true,
  });
}

// Запрос к Claude прошёл, значит баланс пополнили и сообщение устарело
export const clearOutOfMoney = () => toast.dismiss(OUT_OF_MONEY_TOAST);

export function toastError(title, e) {
  if (e.outOfMoney) notifyOutOfMoney();
  else toast.error(title, { description: e.message });
}
