import { useEffect, useRef, useState } from "react";
import { Download, Image as ImageIcon, Loader2, RefreshCw, Search, Sprout } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PRESET_LOGOS } from "@/assets/logos";
import { AppHeader } from "@/components/AppHeader";
import { CardStyleSettings } from "@/components/CardStyleSettings";
import { DescriptionForm } from "@/components/DescriptionForm";
import { DescriptionResult } from "@/components/DescriptionResult";
import { DescriptionStatus } from "@/components/DescriptionStatus";
import { ParamPicker } from "@/components/ParamPicker";
import { ImageSearchDialog } from "@/components/ImageSearchDialog";
import { ModelCompare } from "@/components/ModelCompare";
import { ModelSettings } from "@/components/ModelSettings";
import { PhotoDropzone } from "@/components/PhotoDropzone";
import { PlantTypePicker } from "@/components/PlantTypePicker";
import { PromptEditor } from "@/components/PromptEditor";
import { StepCard } from "@/components/StepCard";
import { Tour } from "@/components/Tour";
import { useModels } from "@/hooks/use-models";
import { usePrompts } from "@/hooks/use-prompts";
import { useTheme } from "@/hooks/use-theme";
import { apiError, clearOutOfMoney, toastError } from "@/lib/api-errors";
import { drawCard } from "@/lib/card-canvas";
import { TOUR_DEMO, tourSteps } from "@/lib/tour";

const EMPTY_DESC = { group: "", breeder: "", experience: "", extra: "" };

// Заготовка «Свой параметр». Пока её не правили, в описание она не идёт
const NEW_PARAM = { label: "Параметр", value: "Значение" };
const isBlankParam = (prm) => prm.label === NEW_PARAM.label && prm.value === NEW_PARAM.value;

export default function App() {
  const { theme, toggle } = useTheme();
  const p = usePrompts();
  const m = useModels();

  const [settings, setSettings] = useState({
    logoUrl: PRESET_LOGOS[0].url,
    logoId: PRESET_LOGOS[0].id,
    logoPos: "top-left",
    bgColor: "#74ab2c",
    textColor: "#ffffff",
  });
  const [styleOpen, setStyleOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [imageSearchOpen, setImageSearchOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const [plantName, setPlantName] = useState("");
  const [photo, setPhoto] = useState(null);
  const [params, setParams] = useState(null);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  // Счётчик запросов на отрисовку: 0 — карточку ещё не собирали
  const [cardTick, setCardTick] = useState(0);
  const drawSeq = useRef(0);

  const [desc, setDesc] = useState(EMPTY_DESC);
  const [descLoading, setDescLoading] = useState(false);
  const [sections, setSections] = useState(null);
  // Какая модель написала текст на экране: после сравнения это не всегда основная
  const [sectionsModel, setSectionsModel] = useState(null);
  // По каким параметрам написан текст на экране и по каким ушёл последний запрос.
  // Расходятся с текущими — описание устарело, см. автообновление ниже
  const [sectionsKey, setSectionsKey] = useState(null);
  const [askedKey, setAskedKey] = useState(null);
  // Открыто окно правки параметра: пока человек печатает, описание не трогаем
  const [editing, setEditing] = useState(false);
  const descSeq = useRef(0);
  const descAbort = useRef(null);
  const generateRef = useRef(null);

  // Обучение: шаги тура и пример растения, на котором их показываем, пока своего нет
  const [tour, setTour] = useState(null);
  const [demo, setDemo] = useState(null);
  const demoSeq = useRef(0);

  const fetchParams = async () => {
    if (!plantName.trim()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/plant-params", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plantName, typeId: p.typeId, model: m.selected }),
      });
      const parsed = await res.json();
      if (!res.ok) throw apiError(parsed, "Сервер ответил ошибкой");
      clearOutOfMoney();
      if (!parsed.length) {
        toast.warning("Не нашли такое растение", {
          description: "Проверьте название или добавьте характеристики вручную",
        });
      }
      setParams(parsed);
      setSelected([]);
      resetCard();
      resetDescription();
    } catch (e) {
      toastError("Не удалось получить характеристики", e);
    }
    setLoading(false);
  };

  // Запрос на описание без модели: её добавляет тот, кто отправляет.
  // Обычная генерация шлёт основную, сравнение шлёт каждую из выбранных.
  // В описание идут все параметры, кроме нетронутых заготовок «Свой параметр».
  // descKey — их отпечаток: по нему видно, что текст написан по другим значениям.
  const descParams = (params || []).filter(prm => !isBlankParam(prm));
  const descKey = JSON.stringify(descParams.map(prm => [prm.label, prm.value]));
  const descRequest = { plantName, params: descParams, typeId: p.typeId, ...desc };

  // Текст из сравнения становится обычным результатом шага 3
  const takeCompared = (data) => {
    setSections(data.sections);
    setSectionsModel(data.model);
    setSectionsKey(descKey);
    setAskedKey(descKey);
    setCompareOpen(false);
    toast.success("Текст перенесён в описание");
  };

  // auto: обновление после правки параметров. Прежний текст остаётся на экране,
  // пока не придёт новый, и пишет его та же модель, что написала прежний.
  const generateDescription = async ({ auto = false } = {}) => {
    const seq = ++descSeq.current;
    descAbort.current?.abort();
    const ctrl = (descAbort.current = new AbortController());
    const key = descKey;
    const model = auto && sections ? sectionsModel : m.selected;
    setAskedKey(key);
    setDescLoading(true);
    if (!auto) setSections(null);
    try {
      const res = await fetch("/api/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...descRequest, model }),
        signal: ctrl.signal,
      });
      const data = await res.json();
      // Пока ждали, ушёл запрос новее или начали другое растение: этот ответ не нужен
      if (seq !== descSeq.current) return;
      if (!res.ok) throw apiError(data, "Сервер ответил ошибкой");
      clearOutOfMoney();
      setSections(data.sections);
      setSectionsModel(data.model);
      setSectionsKey(key);
    } catch (e) {
      if (seq !== descSeq.current) return;
      toastError(auto ? "Описание не обновилось" : "Описание не сгенерировалось", e);
    }
    setDescLoading(false);
  };
  generateRef.current = generateDescription;

  const resetDescription = () => {
    descSeq.current++;
    descAbort.current?.abort();
    setSections(null);
    setSectionsKey(null);
    setAskedKey(null);
    setDescLoading(false);
    setEditing(false);
  };

  // Текст на экране написан по другим параметрам
  const descStale = !!sections && descKey !== sectionsKey;
  // По нынешним параметрам уже спрашивали, а текст остался прежним: запрос упал
  const descFailed = descStale && !descLoading && askedKey === descKey;

  // Готовое описание следует за правкой параметров, как и карточка. Запрос к модели
  // платный, поэтому ждём, пока закроют окно правки, и по одним и тем же параметрам
  // дважды не спрашиваем: после ошибки повтор только по кнопке.
  const hasDescription = !!sections || descLoading;
  useEffect(() => {
    if (!hasDescription || editing || askedKey === null || descKey === askedKey) return;
    // Пауза на случай, если следом откроют правку соседнего параметра
    const timer = setTimeout(() => generateRef.current({ auto: true }), 1500);
    return () => clearTimeout(timer);
  }, [hasDescription, editing, descKey, askedKey]);

  const renderCard = async () => {
    const seq = ++drawSeq.current;
    setRendering(true);
    try {
      const url = await drawCard({
        photo,
        params,
        selected,
        settings,
        iconFor: p.iconFor,
        isStarParam: p.isStarParam,
      });
      // Пока рисовали, пришла правка новее: эта картинка уже устарела
      if (seq !== drawSeq.current) return;
      setPreviewUrl(url);
    } catch (e) {
      if (seq !== drawSeq.current) return;
      // Прежняя картинка больше не совпадает с параметрами на экране
      setPreviewUrl(null);
      toast.error("Карточка не нарисовалась", { description: e.message });
    }
    setRendering(false);
  };

  const buildCard = () => setCardTick(t => t + 1);

  const resetCard = () => {
    drawSeq.current++;
    setCardTick(0);
    setPreviewUrl(null);
    setRendering(false);
  };

  // Собранная карточка сама следует за правками: значениями и названиями параметров,
  // выбором чипов, фото, цветами, логотипом. Иначе в чипе уже новое значение,
  // а в превью и в «Скачать JPG» остаётся прежняя картинка.
  useEffect(() => {
    if (!cardTick) return;
    drawSeq.current++; // отрисовка, которая ещё в пути, устарела
    setRendering(true);
    // Пауза, чтобы не перерисовывать на каждую букву при наборе
    const timer = setTimeout(renderCard, 250);
    return () => clearTimeout(timer);
    // p.prompts и p.typeId — вместо iconFor / isStarParam: от них зависят иконки и звёзды
  }, [cardTick, photo, params, selected, settings, p.prompts, p.typeId]);

  const startOver = () => {
    setPlantName("");
    setPhoto(null);
    setParams(null);
    setSelected([]);
    resetCard();
    resetDescription();
    setDesc(EMPTY_DESC);
  };

  // Сравнивать есть смысл, когда подключено хотя бы две модели
  const canCompare = m.models.filter(x => x.available).length > 1;

  // Пока характеристики не подобраны, шагов 2 и 3 на странице нет, и тур идёт по примеру.
  // Пример только показывается и в состояние не попадает: платных запросов он не вызывает
  // и не затирает ответ модели, если тот придёт, пока идёт обучение.
  const startTour = () => {
    const withDemo = !params;
    setTour(tourSteps({ demo: withDemo, canCompare }));
    if (!withDemo) return;
    const seq = ++demoSeq.current;
    setDemo(TOUR_DEMO);
    // Карточку примера рисует тот же код, что и настоящую: с текущим логотипом и цветами.
    // Не нарисуется — шаг про готовую карточку подсветит весь шаг 2.
    drawCard({ ...TOUR_DEMO, settings, iconFor: p.iconFor, isStarParam: p.isStarParam })
      .then(url => seq === demoSeq.current && setDemo(d => d && { ...d, previewUrl: url }))
      .catch(() => {});
  };

  const endTour = () => {
    demoSeq.current++;
    setTour(null);
    setDemo(null);
  };

  // Что на экране: рабочие данные или пример для обучения
  const v = demo
    ? {
        ...demo,
        typeLabel: p.types.find(t => t.id === demo.typeId)?.label,
        loading: false,
        rendering: false,
        descLoading: false,
        descStale: false,
        descFailed: false,
        sectionsModel: null,
      }
    : {
        plantName, photo, params, selected, previewUrl, desc, sections, sectionsModel,
        typeId: p.typeId,
        typeLabel: p.activeType?.label,
        loading, rendering, descLoading, descStale, descFailed,
      };

  const toggleParam = (i) =>
    setSelected(prev => (prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]));

  const patchParam = (i, patch) =>
    setParams(list => list.map((item, idx) => (idx === i ? { ...item, ...patch } : item)));

  const addParam = () => {
    setParams(list => [...(list || []), { ...NEW_PARAM }]);
    setSelected(prev => [...prev, (params?.length || 0)]);
  };

  return (
    <TooltipProvider delayDuration={300}>
      <div className="min-h-screen bg-background pb-16">
        <AppHeader theme={theme} onToggleTheme={toggle} onStartTour={startTour} />

        <main className="mx-auto max-w-5xl space-y-4 px-4 py-6 md:px-8">
          <CardStyleSettings
            settings={settings}
            onChange={setSettings}
            open={styleOpen}
            onOpenChange={setStyleOpen}
          />
          <PromptEditor p={p} open={editorOpen} onOpenChange={setEditorOpen} />
          <ModelSettings m={m} open={modelOpen} onOpenChange={setModelOpen} />

          <StepCard
            step={1}
            title="Фото и название растения"
            description="Название — как на сайте, вместе с сортом."
          >
            <div className="flex flex-wrap gap-6">
              <PhotoDropzone
                photo={v.photo}
                onPhoto={setPhoto}
                onSearch={() => setImageSearchOpen(true)}
                canSearch={!!v.plantName.trim()}
              />
              <div className="min-w-56 flex-1 space-y-4">
                <Field data-tour="name">
                  <FieldLabel htmlFor="plant-name">Полное название</FieldLabel>
                  <Input
                    id="plant-name"
                    value={v.plantName}
                    onChange={e => setPlantName(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && fetchParams()}
                    placeholder="Гортензия метельчатая Polar Bear"
                    className="font-heading md:text-base"
                  />
                </Field>

                <PlantTypePicker
                  types={p.types}
                  value={v.typeId}
                  onChange={p.setTypeId}
                  onOpenEditor={() => {
                    p.setDraftTypeId(p.typeId);
                    setEditorOpen(true);
                  }}
                />

                <Button onClick={fetchParams} disabled={v.loading || !v.plantName.trim()} data-tour="fetch">
                  {v.loading ? <Loader2 className="animate-spin" /> : <Search />}
                  {v.loading ? "Ищу характеристики..." : "Подобрать характеристики"}
                </Button>
              </div>
            </div>
          </StepCard>

          {v.params && (
            <StepCard
              step={2}
              title="Карточка для каталога"
              description="Нажмите на параметр, чтобы вывести его на картинку. Карандаш — правка значения."
              data-tour="card-step"
              action={
                <Button onClick={buildCard} disabled={v.rendering || !v.selected.length} data-tour="card-build">
                  {v.rendering ? <Loader2 className="animate-spin" /> : <ImageIcon />}
                  Собрать карточку
                </Button>
              }
            >
              <ParamPicker
                params={v.params}
                selected={v.selected}
                settings={settings}
                iconFor={p.iconFor}
                isStarParam={p.isStarParam}
                onToggle={toggleParam}
                onPatch={patchParam}
                onAdd={addParam}
                onEditing={setEditing}
              />

              {v.previewUrl && (
                <div data-tour="card-preview" className="mt-6 flex flex-wrap items-start gap-5 border-t pt-5">
                  <img
                    src={v.previewUrl}
                    alt={`Карточка: ${v.plantName}`}
                    className={`w-72 max-w-full rounded-xl shadow-lg ring-1 ring-foreground/10 transition-opacity ${v.rendering ? "opacity-60" : ""}`}
                  />
                  <div className="flex flex-col gap-2">
                    {/* Пока карточка перерисовывается, в превью ещё старая картинка: скачать её нельзя */}
                    {v.rendering ? (
                      <Button size="lg" disabled>
                        <Loader2 className="animate-spin" /> Скачать JPG
                      </Button>
                    ) : (
                      <Button asChild size="lg">
                        <a href={v.previewUrl} download={`${v.plantName.replace(/\s+/g, "_") || "card"}.jpg`}>
                          <Download /> Скачать JPG
                        </a>
                      </Button>
                    )}
                    <Button variant="outline" onClick={buildCard} disabled={v.rendering}>
                      <RefreshCw /> Перерисовать
                    </Button>
                    <Button variant="ghost" onClick={startOver}>
                      <Sprout /> Новая карточка
                    </Button>
                  </div>
                </div>
              )}
            </StepCard>
          )}

          {v.params && (
            <StepCard
              step={3}
              title="Описание для сайта"
              description="Текст, таблица характеристик и FAQ — по промпту выбранного типа растения."
              data-tour="desc-step"
            >
              <DescriptionForm
                values={v.desc}
                onChange={setDesc}
                onGenerate={() => generateDescription()}
                loading={v.descLoading}
                typeLabel={v.typeLabel}
                modelLabel={m.selectedLabel}
                onCompare={canCompare ? () => setCompareOpen(true) : undefined}
              />
              {v.descStale && (
                <DescriptionStatus
                  state={v.descFailed ? "failed" : editing ? "waiting" : "updating"}
                  onRetry={() => generateDescription({ auto: true })}
                />
              )}
              {v.sections && (
                // Устаревший текст приглушён, пока не придёт новый
                <div className={`transition-opacity ${v.descStale && !v.descFailed ? "opacity-60" : ""}`}>
                  <DescriptionResult
                    sections={v.sections}
                    disclaimer={p.disclaimer}
                    modelLabel={v.sectionsModel && m.labelOf(v.sectionsModel)}
                  />
                </div>
              )}
            </StepCard>
          )}

          {!v.params && (
            <Card size="sm">
              <CardContent className="py-8 text-center text-sm text-muted-foreground">
                Карточка и описание появятся, когда подберём характеристики растения.
              </CardContent>
            </Card>
          )}
        </main>

        <ModelCompare
          open={compareOpen}
          onOpenChange={setCompareOpen}
          m={m}
          request={descRequest}
          plantName={plantName}
          onUse={takeCompared}
        />

        <ImageSearchDialog
          open={imageSearchOpen}
          onOpenChange={setImageSearchOpen}
          plantName={plantName}
          typeId={p.typeId}
          onPick={setPhoto}
        />

        <Toaster position="bottom-right" theme={theme} />
        {tour && <Tour steps={tour} onClose={endTour} />}
      </div>
    </TooltipProvider>
  );
}
