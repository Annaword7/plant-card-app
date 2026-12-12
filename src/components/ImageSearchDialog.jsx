import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { notifyOutOfMoney } from "@/lib/api-errors";
import { cn } from "cn";

function ResultTile({ image, picking, onPick }) {
  return (
    <figure className="group relative overflow-hidden rounded-lg border bg-muted/40">
      <button
        type="button"
        onClick={onPick}
        disabled={!!picking}
        className="block w-full cursor-pointer disabled:cursor-wait"
        title={image.title}
      >
        <img
          src={image.thumb}
          alt={image.title}
          loading="lazy"
          // Превью у части источников отдаётся через их прокси и иногда отваливается —
          // тогда показываем саму картинку
          onError={e => {
            if (e.currentTarget.src !== image.full) e.currentTarget.src = image.full;
          }}
          className={cn(
            "aspect-square w-full object-cover transition-transform group-hover:scale-105",
            picking === image.id && "opacity-50"
          )}
        />
        {picking === image.id && (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Loader2 className="size-6 animate-spin" />
          </span>
        )}
      </button>

      <figcaption className="space-y-0.5 border-t bg-card p-2 text-[11px] leading-tight text-muted-foreground">
        <div className="flex items-center justify-between gap-1">
          <span className="truncate font-medium text-foreground">
            {image.width}×{image.height}
          </span>
          <a
            href={image.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 hover:text-foreground"
            title="Открыть источник"
          >
            <ExternalLink className="size-3" />
          </a>
        </div>
        <div className="truncate" title={`${image.author} · ${image.source}`}>
          {image.author}
        </div>
        <div className="truncate" title={image.license}>{image.license}</div>
      </figcaption>
    </figure>
  );
}

// Сервер раскладывает выдачу по ступеням: сначала фото самого сорта, потом вида и рода.
// Запрос, набранный вручную, ищется как есть, а если нашлось мало, то и по его началу.
const GROUP_TITLES = {
  cultivar: term => `Сорт ${term}`,
  species: term => `Вид ${term}`,
  genus: term => `Род ${term}`,
  query: term => `По запросу «${term}»`,
  related: term => `По запросу «${term}»`,
  web: term => `Яндекс Картинки: «${term}»`,
};

// Поисковик отдаёт фото с чужих сайтов. Автора и лицензии у них нет, и об этом
// надо сказать рядом с группой, а не только мелко под каждой картинкой.
const GROUP_NOTES = {
  web: "Фото с чужих сайтов. Права на них не проверены.",
};

// Поиск фото растения в открытых источниках. Выбранную картинку скачивает
// сервер: внешний файл «пачкает» canvas, и карточку уже не выгрузить в JPG.
export function ImageSearchDialog({ open, onOpenChange, plantName, typeId, onPick }) {
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState([]);
  // По чему искали на самом деле: название латиницей и сорт, если он есть
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  const [picking, setPicking] = useState(null);
  const [searched, setSearched] = useState(false);

  const run = useCallback(async (custom) => {
    setLoading(true);
    setSearched(true);
    try {
      const res = await fetch("/api/image-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plantName, typeId, query: custom }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Поиск не ответил");
      setGroups(data.groups);
      setFound({ name: data.name, cultivar: data.cultivar });
      // Без модели ищем по названию как есть, результаты будут хуже
      if (data.outOfMoney) notifyOutOfMoney();
      if (!data.groups.length) {
        toast.warning("Ничего не нашлось", {
          description: "Попробуйте латинское название растения",
        });
      }
    } catch (e) {
      toast.error("Поиск не удался", { description: e.message });
      setGroups([]);
      setFound(null);
    }
    setLoading(false);
  }, [plantName, typeId]);

  // При каждом открытии ищем заново: название могло поменяться
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setGroups([]);
    setFound(null);
    setSearched(false);
    run();
  }, [open, run]);

  const pick = async (image) => {
    setPicking(image.id);
    try {
      const res = await fetch("/api/fetch-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: image.full }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Не скачалось");
      onPick(data.dataUrl);
      onOpenChange(false);
      toast.success("Фото загружено", {
        description: `${image.author} · ${image.license}`,
      });
    } catch (e) {
      toast.error("Картинка не загрузилась", { description: e.message });
    }
    setPicking(null);
  };

  // Искали сорт, а проверенных фото сорта нет: об этом надо сказать прямо,
  // иначе чужой сорт того же вида легко принять за свой
  const missed = !!found?.cultivar && groups.length > 0 && !groups.some(g => g.level === "cultivar");
  const hasWeb = groups.some(g => g.level === "web");
  const lower = groups.find(g => g.level === "species" || g.level === "genus");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Фото из интернета</DialogTitle>
          <DialogDescription>
            Снимки из открытых источников, сначала самые точные совпадения. Под каждым
            автор и лицензия: большинство требует указать авторство.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === "Enter" && run(query)}
            placeholder={found?.name || plantName}
          />
          <Button variant="outline" onClick={() => run(query)} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <Search />}
            Искать
          </Button>
        </div>

        {found && !loading && (
          <p className="text-xs text-muted-foreground">
            Искали: {found.name}
            {missed && hasWeb && (
              <>
                . В открытых источниках фото сорта {found.cultivar} не нашлось, смотрите
                выдачу Яндекса.
                {lower && " Ниже неё снимки вида и рода: сорт может выглядеть иначе."}
              </>
            )}
            {missed && !hasWeb && (
              <>
                . Фото сорта {found.cultivar} не нашлось. Ниже снимки{" "}
                {lower?.level === "species" ? "вида" : "рода"}: сорт может выглядеть иначе.
              </>
            )}
          </p>
        )}

        <div className="-mx-1 flex-1 overflow-y-auto px-1">
          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="aspect-square rounded-lg" />
              ))}
            </div>
          ) : groups.length ? (
            groups.map(group => (
              <section key={`${group.level}:${group.term}`} className="mb-5 last:mb-0">
                <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                  {GROUP_TITLES[group.level]?.(group.term) ?? group.term}
                  <span className="text-xs font-normal text-muted-foreground">
                    {group.images.length}
                  </span>
                  {GROUP_NOTES[group.level] && (
                    <span className="basis-full text-xs font-normal text-muted-foreground">
                      {GROUP_NOTES[group.level]}
                    </span>
                  )}
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {group.images.map(img => (
                    <ResultTile
                      key={img.id}
                      image={img}
                      picking={picking}
                      onPick={() => pick(img)}
                    />
                  ))}
                </div>
              </section>
            ))
          ) : searched ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Ничего не нашлось. Попробуйте латинское название, например
              «Hydrangea paniculata Polar Bear».
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
