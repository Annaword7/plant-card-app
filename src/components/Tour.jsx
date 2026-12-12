import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "cn";

const PAD = 6; // поле вокруг подсвеченного элемента
const GAP = 12; // от подсветки до подсказки
const EDGE = 12; // от подсказки до края окна
// Столько кадров подряд цель должна стоять на месте, чтобы считать прокрутку законченной
const CALM_FRAMES = 8;

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

function findTarget(step) {
  for (const name of step.targets || []) {
    const el = document.querySelector(`[data-tour="${name}"]`);
    if (el) return el;
  }
  return null;
}

// Прокручиваем, только если цель не видна целиком или подсказке негде встать:
// лишние рывки страницы между соседними шагами мешают читать
function bringIntoView(el, popover, smooth) {
  const r = el.getBoundingClientRect();
  const header = document.querySelector('[data-tour="header"]')?.getBoundingClientRect().bottom ?? 0;
  const top = header + PAD + EDGE;
  const bottom = window.innerHeight - PAD - EDGE;
  const room = (popover?.offsetHeight ?? 200) + GAP;

  const visible = r.top >= top && r.bottom <= bottom;
  if (visible && (bottom - r.bottom >= room || r.top - EDGE - PAD >= room)) return;

  // Цель с подсказкой помещаются под шапкой: ставим их посередине.
  // Не помещаются: верх цели под шапку, подсказка ляжет поверх её нижней части.
  const spare = bottom - top - r.height - room;
  const want = spare >= 0 ? top + spare / 2 : top;
  window.scrollBy({ top: r.top - want, behavior: smooth ? "smooth" : "auto" });
}

function place(box, size, vw, vh) {
  if (!box) return { left: (vw - size.w) / 2, top: (vh - size.h) / 2 };
  const below = box.top + box.height + PAD + GAP;
  const above = box.top - PAD - GAP - size.h;
  // Под целью, если хватает места, иначе над ней, иначе поверх её нижней части.
  // Последний clamp держит подсказку на экране, даже когда цель прокрутили за край.
  const top = below + size.h <= vh - EDGE ? below : above >= EDGE ? above : vh;
  return {
    left: clamp(box.left - PAD, EDGE, Math.max(EDGE, vw - size.w - EDGE)),
    top: clamp(top, EDGE, Math.max(EDGE, vh - size.h - EDGE)),
  };
}

// Тур по интерфейсу: затемняет страницу, подсвечивает элемент текущего шага
// и показывает рядом подсказку. Страница под ним на время тура не реагирует
// ни на мышь, ни на клавиатуру.
export function Tour({ steps, onClose }) {
  const [index, setIndex] = useState(0);
  // Где сейчас цель и какого размера окно. Обновляется по кадрам: цель едет
  // вместе с прокруткой, раскрытием блоков и сменой размера окна
  const [frame, setFrame] = useState(() => ({ box: null, vw: window.innerWidth, vh: window.innerHeight }));
  const [size, setSize] = useState(null);
  // На каком шаге страница уже доехала до цели. До этого подсказка скрыта,
  // иначе она прыгала бы по экрану, пока идёт прокрутка
  const [calmAt, setCalmAt] = useState(-1);
  const popoverRef = useRef(null);
  const nextRef = useRef(null);

  const step = steps[index];
  const last = index === steps.length - 1;
  const calm = calmAt === index;

  const go = (dir) => {
    const to = index + dir;
    if (to < 0) return;
    if (to >= steps.length) onClose();
    else setIndex(to);
  };

  // Страница под туром неактивна: inert снимает и клики, и фокус с клавиатуры
  useEffect(() => {
    const root = document.getElementById("root");
    const focused = document.activeElement;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = false;
      focused?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf;
    let aimed = null;
    let seen = null;
    let still = 0;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = findTarget(step);
      if (el !== aimed) {
        // Цель появилась или вместо запасной нашлась основная
        aimed = el;
        still = 0;
        if (el && !step.fixed) bringIntoView(el, popoverRef.current, smooth);
      }
      const r = el?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const now = [r?.left, r?.top, r?.width, r?.height, vw, vh].map(n => Math.round(n ?? -1)).join();
      if (now !== seen) {
        seen = now;
        still = 0;
        setFrame({ box: r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null, vw, vh });
      } else if (++still === CALM_FRAMES) {
        setCalmAt(index);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [step, index]);

  // Размер подсказки зависит от текста шага и ширины окна
  useLayoutEffect(() => {
    const el = popoverRef.current;
    setSize({ w: el.offsetWidth, h: el.offsetHeight });
  }, [index, frame.vw]);

  // Фокус на «Далее», чтобы тур листался с клавиатуры. Если человек уже стоит
  // на другой кнопке подсказки, например листает назад, его не сбиваем.
  useEffect(() => {
    if (calm && !popoverRef.current.contains(document.activeElement)) {
      nextRef.current.focus({ preventScroll: true });
    }
  }, [calm]);

  const { box, vw, vh } = frame;
  const pos = size ? place(box, size, vw, vh) : { left: 0, top: 0 };
  const shown = calm && !!size;

  return createPortal(
    <div className="fixed inset-0 z-[100] animate-in fade-in-0 duration-200">
      {/* Затемнение. Вокруг цели его рисует тень подсветки, без цели оно сплошное.
          Слой заодно перехватывает клики там, где браузер не знает про inert. */}
      <div className={cn("absolute inset-0", !box && "bg-black/55")} />
      {box && (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-[14px]"
          style={{
            left: box.left - PAD,
            top: box.top - PAD,
            width: box.width + PAD * 2,
            height: box.height + PAD * 2,
            boxShadow: "0 0 0 2px var(--primary), 0 0 0 200vmax rgb(0 0 0 / 0.55)",
          }}
        />
      )}

      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className={cn(
          "absolute w-[min(22rem,calc(100vw-1.5rem))] rounded-xl bg-popover p-4 text-popover-foreground shadow-xl ring-1 ring-foreground/10 transition-opacity duration-150",
          shown ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        style={pos}
      >
        <div aria-live="polite">
          <h2 id="tour-title" className="pr-8 font-heading text-base leading-snug font-medium">
            {step.title}
          </h2>
          <div id="tour-text" className="mt-2 space-y-2 text-sm leading-relaxed">
            {step.text.map((line, i) => <p key={i}>{line}</p>)}
          </div>
        </div>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onClose}
          aria-label="Закрыть обучение"
          className="absolute top-2.5 right-2.5 text-muted-foreground"
        >
          <X />
        </Button>

        <div className="mt-4 flex items-center gap-2">
          <span className="mr-auto text-xs text-muted-foreground tabular-nums">
            {index + 1} из {steps.length}
          </span>
          {index > 0 && (
            <Button variant="outline" onClick={() => go(-1)}>Назад</Button>
          )}
          <Button ref={nextRef} onClick={() => go(1)}>{last ? "Готово" : "Далее"}</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
