import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// Текстовые модели: каталог с сервера и общий для всех выбор.
// Пока список не пришёл, selected равен null, и сервер сам берёт сохранённую модель.
export function useModels() {
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/models")
      .then(r => r.json())
      .then(d => {
        if (d?.models?.length) setData(d);
      })
      .catch(() => {});
  }, []);

  const models = data?.models || [];
  const selected = data?.selected || null;

  const labelOf = useCallback(
    (id) => models.find(m => m.id === id)?.label || id,
    [models]
  );

  const select = useCallback(async (id) => {
    if (!data || id === data.selected) return;
    const before = data;
    // Переключаем сразу: следующий запрос должен уйти уже в новую модель
    setData({ ...data, selected: id });
    setSaving(true);
    try {
      const res = await fetch("/api/models/selected", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: id }),
      });
      const next = await res.json();
      if (!res.ok) throw new Error(next.error || "Сервер ответил ошибкой");
      setData(next);
      toast.success(`Теперь тексты пишет ${labelOf(id)}`);
    } catch (e) {
      setData(before);
      toast.error("Модель не сохранилась", { description: e.message });
    }
    setSaving(false);
  }, [data, labelOf]);

  return {
    models,
    providers: data?.providers || [],
    selected,
    selectedLabel: selected ? labelOf(selected) : null,
    labelOf,
    select,
    saving,
  };
}
