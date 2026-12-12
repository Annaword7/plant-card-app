import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Flower, Leaf, Snowflake, Sprout, Sun } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { seasonLine, wishFor } from "@/lib/daily-wish";

// Значок и его цвет под время года: зелёная снежинка смотрится странно
const SEASONS = {
  spring: { Icon: Sprout, color: "text-primary" },
  summer: { Icon: Sun, color: "text-amber-500" },
  autumn: { Icon: Leaf, color: "text-amber-600 dark:text-amber-500" },
  winter: { Icon: Snowflake, color: "text-sky-500 dark:text-sky-400" },
};

const PETAL_COUNT = 14;
// Самый медленный лепесток: задержка до 1,2 с и полёт до 5,2 с
const PETALS_MS = 6500;

// Лепестки летят поверх страницы и не мешают нажатиям. Если в системе выключена
// анимация, слой не показывается совсем.
function Petals() {
  const [petals] = useState(() =>
    Array.from({ length: PETAL_COUNT }, () => {
      const size = 8 + Math.random() * 8;
      return {
        left: `${Math.random() * 100}%`,
        width: size,
        height: size * 1.25,
        animationDelay: `${(Math.random() * 1.2).toFixed(2)}s`,
        animationDuration: `${(3.2 + Math.random() * 2).toFixed(2)}s`,
        "--petal-drift": `${Math.round((Math.random() - 0.5) * 160)}px`,
        "--petal-spin": `${Math.round((Math.random() - 0.5) * 900)}deg`,
      };
    })
  );

  return createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 overflow-hidden motion-reduce:hidden">
      {petals.map((style, i) => (
        <span
          key={i}
          style={style}
          className="absolute top-0 animate-petal-fall rounded-[100%_0_100%_0] bg-pink-400/80 dark:bg-pink-300/70"
        />
      ))}
    </div>,
    document.body
  );
}

// Пасхалка: значок в шапке выглядит как логотип, но по нажатию лист расцветает,
// сыплются лепестки и открывается пожелание дня со счётом дней до весны.
export function DailyWish() {
  const [open, setOpen] = useState(false);
  // Дата берётся при каждом открытии: вкладку с сервисом держат открытой сутками
  const [today, setToday] = useState(() => new Date());
  // Метка времени последнего открытия, 0 значит лепестков на экране нет
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    if (!burst) return;
    const timer = setTimeout(() => setBurst(0), PETALS_MS);
    return () => clearTimeout(timer);
  }, [burst]);

  const handleOpenChange = next => {
    if (next) {
      setToday(new Date());
      setBurst(Date.now());
    }
    setOpen(next);
  };

  const season = seasonLine(today);
  const { Icon: SeasonIcon, color: seasonColor } = SEASONS[season.season];

  return (
    <>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Пожелание дня"
            className={cn(
              "group flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors duration-300 focus-visible:ring-3 focus-visible:ring-ring/50",
              open ? "bg-pink-500/10 text-pink-600 dark:text-pink-400" : "bg-primary/10 text-primary"
            )}
          >
            {open ? (
              <Flower className="size-5 animate-in fade-in-0 zoom-in-50 spin-in-[-120deg] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none" />
            ) : (
              <Leaf className="size-5 transition-transform duration-300 group-hover:-rotate-12 motion-reduce:transition-none" />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={10} aria-label="Пожелание дня" className="w-80 max-w-[calc(100vw-2rem)] gap-3 p-4">
          <PopoverHeader className="gap-1.5">
            <PopoverDescription className="text-xs">Пожелание дня</PopoverDescription>
            <PopoverTitle className="font-heading text-base leading-snug font-normal text-pretty">
              {wishFor(today)}
            </PopoverTitle>
            <PopoverDescription className="text-xs">Завтра будет новое.</PopoverDescription>
          </PopoverHeader>
          <Separator />
          <p className="flex items-center gap-2">
            <SeasonIcon className={cn("size-4 shrink-0", seasonColor)} aria-hidden="true" />
            {season.text}
          </p>
        </PopoverContent>
      </Popover>
      {burst > 0 && <Petals key={burst} />}
    </>
  );
}
