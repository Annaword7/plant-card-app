import { Bot, ChevronDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";

// Какая модель подбирает характеристики и пишет описание. Выбор общий для всех.
export function ModelSettings({ m, open, onOpenChange }) {
  const missing = m.providers.filter(p => !p.available);

  return (
    <Card size="sm" className="gap-0 py-0" data-tour="model">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left text-sm">
          <Bot className="size-4 text-muted-foreground" />
          <span className="font-medium">Модель для текстов</span>
          <span className="ml-auto flex min-w-0 items-center gap-2">
            {m.selectedLabel && (
              <span className="truncate text-xs text-muted-foreground">{m.selectedLabel}</span>
            )}
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </span>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <CardContent className="space-y-4 border-t py-4">
            {m.models.length ? (
              <Field>
                <FieldLabel htmlFor="text-model">Модель</FieldLabel>
                <Select value={m.selected || ""} onValueChange={m.select} disabled={m.saving}>
                  <SelectTrigger id="text-model" className="w-full sm:w-96">
                    <SelectValue placeholder="Выберите модель" />
                  </SelectTrigger>
                  <SelectContent>
                    {m.providers.map(provider => (
                      <SelectGroup key={provider.id}>
                        <SelectLabel>
                          {provider.label}
                          {!provider.available && " · не подключён"}
                        </SelectLabel>
                        {m.models.filter(model => model.provider === provider.id).map(model => (
                          <SelectItem key={model.id} value={model.id} disabled={!model.available}>
                            {model.label}
                            <span className="text-xs text-muted-foreground">{model.note}</span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  Подбирает характеристики на шаге 1 и пишет описание на шаге 3.
                  Выбор общий для всех, кто работает в сервисе.
                </FieldDescription>
              </Field>
            ) : (
              <p className="text-sm text-muted-foreground">
                Список моделей не загрузился. Тексты пишет модель, выбранная раньше.
                Обновите страницу, чтобы поменять её.
              </p>
            )}

            {!!m.models.length && (
              <p className="text-sm text-muted-foreground">
                Не знаете, какая лучше? Подберите характеристики растения и нажмите
                «Сравнить модели» на шаге 3. Несколько моделей напишут описание одного
                растения, а вы выберете текст, который нравится больше.
              </p>
            )}

            {!!missing.length && (
              <p className="text-xs text-muted-foreground">
                Не подключены: {missing.map(p => `${p.label} (ключ ${p.envKey})`).join(", ")}.
                Добавьте ключ в переменные сервиса на Railway, и модели станут доступны.
              </p>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
