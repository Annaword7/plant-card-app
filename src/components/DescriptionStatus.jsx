import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

// Что происходит с описанием после правки параметров.
// waiting: окно правки ещё открыто; updating: запрос к модели в пути;
// failed: обновить не вышло, повтор только по кнопке — запрос к модели платный.
export function DescriptionStatus({ state, onRetry }) {
  if (state === "failed") {
    return (
      <div
        role="alert"
        className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm"
      >
        <div>
          <p className="font-medium">Описание не обновилось</p>
          <p className="text-muted-foreground">Оно написано по прежним параметрам.</p>
        </div>
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw /> Обновить описание
        </Button>
      </div>
    );
  }

  return (
    <p role="status" className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
      {state === "updating" && <Loader2 className="size-4 animate-spin" />}
      {state === "updating"
        ? "Обновляю описание под новые параметры..."
        : "Параметры изменились. Описание обновится, когда закроете окно правки."}
    </p>
  );
}
