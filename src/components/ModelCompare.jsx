import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Eye, Loader2, Scale, TriangleAlert } from "lucide-react";
import { boldQuestions } from "@/lib/markdown";
import { Blocks } from "@/components/DescriptionResult";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

// Больше четырёх колонок рядом уже не прочитать
const MAX_MODELS = 4;
const VARIANTS = ["А", "Б", "В", "Г"];

const SECTIONS = [
  { key: "main", label: "Описание" },
  { key: "intro", label: "Краткое" },
  { key: "meta", label: "Мета-теги" },
  { key: "table", label: "Характеристики" },
  { key: "faq", label: "Вопрос — Ответ" },
];

const sectionText = (sections, key) =>
  key === "faq" ? boldQuestions(sections.faq) : sections[key] || "";

// Что предложить для первого сравнения: основную модель и по одной
// «на каждый день» от каждого подключённого провайдера
function defaultPicks(models, selected) {
  const available = models.filter(m => m.available);
  const picks = available.filter(m => m.id === selected);
  const seen = new Set();
  for (const m of available) {
    if (m.tier !== "balanced" || m.id === selected || seen.has(m.provider)) continue;
    seen.add(m.provider);
    picks.push(m);
  }
  for (const m of available) {
    if (picks.length >= 2) break;
    if (!picks.includes(m)) picks.push(m);
  }
  return picks.slice(0, MAX_MODELS).map(m => m.id);
}

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const pluralRu = new Intl.PluralRules("ru");
const WORD_FORMS = { one: "слово", few: "слова", many: "слов", other: "слова" };

function wordCount(sections) {
  const n = Object.values(sections).join(" ").split(/\s+/).filter(Boolean).length;
  return `${n} ${WORD_FORMS[pluralRu.select(n)]}`;
}

const formatCost = (usd) =>
  usd < 0.001 ? "меньше 0,001 $" : `≈ ${usd.toFixed(3).replace(".", ",")} $`;

function Column({ run, title, section, hidden, isMain, saving, onUse, onMakeMain }) {
  const { data } = run;
  // Ответ без разделов показываем целиком на любой вкладке: делить его не по чему
  const text = !data ? "" : data.unstructured ? data.sections.main : sectionText(data.sections, section);

  return (
    // Колонка занимает две строки общей сетки, шапку и текст. Шапки у всех одной высоты,
    // поэтому тексты начинаются на одном уровне и их удобно читать поперёк.
    <section className="row-span-2 mb-3 grid min-w-0 grid-rows-subgrid gap-y-0 rounded-lg border bg-card md:mb-0">
      {/* Шапка прилипает: в длинном тексте видно, чья это колонка, и кнопки под рукой */}
      <header className="sticky top-0 z-10 space-y-2 rounded-t-lg border-b bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-heading text-sm font-medium">{title}</h3>
          {isMain && !hidden && <Badge variant="secondary">основная</Badge>}
        </div>

        {run.status === "loading" && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Пишет…
          </p>
        )}

        {run.status === "done" && (
          <>
            <p className="text-xs text-muted-foreground">
              {[
                `${Math.max(1, Math.round(data.ms / 1000))} с`,
                wordCount(data.sections),
                // Цена выдаёт модель, поэтому вслепую её не показываем
                !hidden && data.cost != null && formatCost(data.cost),
              ].filter(Boolean).join(" · ")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={onUse}>
                <ArrowDownToLine /> Взять этот текст
              </Button>
              {(hidden || !isMain) && (
                <Button size="sm" variant="outline" onClick={onMakeMain} disabled={saving}>
                  Сделать основной
                </Button>
              )}
            </div>
          </>
        )}
      </header>

      <div className="space-y-3 p-3">
        {run.status === "loading" && (
          <div className="space-y-2">
            {[92, 100, 84, 96, 60].map((w, i) => (
              <Skeleton key={i} className="h-3" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}

        {run.status === "error" && (
          <div className="space-y-1 text-sm">
            <p className="flex items-start gap-1.5 text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {run.error}
            </p>
            {run.detail && (
              <p className="text-xs break-words text-muted-foreground">{run.detail}</p>
            )}
          </div>
        )}

        {run.status === "done" && (
          <>
            {data.truncated && (
              <p className="text-xs text-destructive">Ответ оборвался: модели не хватило лимита.</p>
            )}
            {data.unstructured && (
              <p className="text-xs text-muted-foreground">
                Модель не разбила текст на разделы, поэтому он показан целиком.
              </p>
            )}
            {text ? (
              <Blocks text={text} />
            ) : (
              <p className="text-sm text-muted-foreground">В этом ответе такого раздела нет.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// Сравнение моделей: один и тот же запрос уходит в каждую выбранную модель,
// ответы встают в колонки рядом. request: тело обычного запроса на описание.
export function ModelCompare({ open, onOpenChange, m, request, plantName, onUse }) {
  const [picked, setPicked] = useState([]);
  const [blind, setBlind] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [runs, setRuns] = useState([]);
  const [section, setSection] = useState("main");
  const runSeq = useRef(0);
  const ranFor = useRef(null);

  const requestKey = JSON.stringify(request);
  const running = runs.some(r => r.status === "loading");
  const hidden = blind && !revealed;

  useEffect(() => {
    if (!open) return;
    // Растение или его данные поменялись: прежние ответы уже про другое
    if (ranFor.current !== requestKey) {
      runSeq.current++;
      setRuns([]);
    }
    setPicked(prev => {
      const still = prev.filter(id => m.models.some(x => x.id === id && x.available));
      return still.length ? still : defaultPicks(m.models, m.selected);
    });
  }, [open, m.models.length]);

  const togglePick = (id) =>
    setPicked(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const requestOne = async (id) => {
    try {
      const res = await fetch("/api/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...request, model: id }),
      });
      const data = await res.json();
      if (res.ok) return { status: "done", data };
      return {
        status: "error",
        error: data.error || "Сервер ответил ошибкой",
        detail: data.detail && data.detail !== data.error ? data.detail : null,
      };
    } catch (e) {
      return { status: "error", error: "Нет связи с сервером", detail: e.message };
    }
  };

  const run = () => {
    const seq = ++runSeq.current;
    ranFor.current = requestKey;
    // Колонки идут в порядке каталога. Вслепую порядок случайный,
    // иначе модель легко узнать по месту
    const inCatalogOrder = m.models.filter(x => picked.includes(x.id)).map(x => x.id);
    const order = blind ? shuffle(inCatalogOrder) : inCatalogOrder;
    setRevealed(false);
    setRuns(order.map(id => ({ id, status: "loading" })));
    order.forEach(async (id) => {
      const patch = await requestOne(id);
      // Пока ждали, запустили новое сравнение: этот ответ уже не нужен
      if (seq !== runSeq.current) return;
      setRuns(list => list.map(r => (r.id === id ? { ...r, ...patch } : r)));
    });
  };

  const makeMain = (id) => {
    setRevealed(true);
    m.select(id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Сравнение моделей</DialogTitle>
          <DialogDescription>
            Каждая модель получит один и тот же запрос про «{plantName}». Это столько
            платных генераций, сколько моделей выбрано.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 flex-1 space-y-4 overflow-y-auto px-1">
          <div className="space-y-2">
            {m.providers.map(provider => (
              <div key={provider.id} className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs text-muted-foreground">{provider.label}</span>
                {m.models.filter(model => model.provider === provider.id).map(model => {
                  const on = picked.includes(model.id);
                  return (
                    <Toggle
                      key={model.id}
                      variant="outline"
                      size="sm"
                      pressed={on}
                      onPressedChange={() => togglePick(model.id)}
                      disabled={running || !model.available || (!on && picked.length >= MAX_MODELS)}
                      title={model.note}
                      className="data-[state=on]:border-primary data-[state=on]:bg-primary/10"
                    >
                      {model.label}
                    </Toggle>
                  );
                })}
                {!provider.available && (
                  <span className="text-xs text-muted-foreground">нет ключа {provider.envKey}</span>
                )}
              </div>
            ))}
            {picked.length >= MAX_MODELS && (
              <p className="text-xs text-muted-foreground">
                Выбрано четыре модели, больше рядом не помещается. Чтобы взять другую,
                снимите одну из отмеченных.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Switch
                checked={blind}
                onCheckedChange={v => {
                  setBlind(v);
                  setRevealed(false);
                }}
              />
              Скрыть названия моделей
            </label>
            <span className="text-xs text-muted-foreground">
              Так проще судить по тексту, а не по имени.
            </span>
            <span className="flex-1" />
            {picked.length < 2 && (
              <span className="text-xs text-muted-foreground">Выберите хотя бы две модели</span>
            )}
            <Button onClick={run} disabled={running || picked.length < 2}>
              {running ? <Loader2 className="animate-spin" /> : <Scale />}
              {running ? "Модели пишут…" : runs.length ? "Сравнить ещё раз" : "Сравнить"}
            </Button>
          </div>

          {runs.length ? (
            <>
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                <ToggleGroup
                  type="single"
                  value={section}
                  onValueChange={v => v && setSection(v)}
                  variant="outline"
                  size="sm"
                  className="flex-wrap"
                >
                  {SECTIONS.map(s => (
                    <ToggleGroupItem key={s.key} value={s.key}>{s.label}</ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {hidden && (
                  <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setRevealed(true)}>
                    <Eye /> Показать названия
                  </Button>
                )}
              </div>

              <div
                className="grid gap-x-3 md:grid-cols-(--cols)"
                style={{ "--cols": `repeat(${runs.length}, minmax(0, 1fr))` }}
              >
                {runs.map((r, i) => (
                  <Column
                    key={r.id}
                    run={r}
                    title={hidden ? `Вариант ${VARIANTS[i]}` : m.labelOf(r.id)}
                    section={section}
                    hidden={hidden}
                    isMain={r.id === m.selected}
                    saving={m.saving}
                    onUse={() => onUse(r.data)}
                    onMakeMain={() => makeMain(r.id)}
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="border-t py-8 text-center text-sm text-muted-foreground">
              Отметьте от двух до четырёх моделей и нажмите «Сравнить».
              Ответы появятся по мере готовности.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
