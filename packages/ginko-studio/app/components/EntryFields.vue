<!-- A run of fields of one entry form. Fields whose `showWhen` does not match stay mounted and hidden (their input stays).
     A choices field with `askAgainWhen` shows "Noch richtig?" when the form asks it (provideAskedFields).
     Where the form is wide enough, short fields sit side by side on a 6-column grid (design A): number, money, time and
     a choice shown as a select take 2 columns, a date (with its shortcuts) 3, every other field the whole row. The
     DOM order stays the reading and tab order; narrow forms (phones) keep one column. -->
<script setup lang="ts">
import { computed, inject } from 'vue'
import { useI18n } from '#imports'
import type { Field, Json, Locale } from '@lupinum/ginko'
import { isShown } from '@lupinum/ginko/internal'
import type { Issue } from '@lupinum/ginko-editor'
import { Button } from '@studio/components/ui/button'
import GinkoField from './fields/GinkoField.vue'
import FactUses from './FactUses.vue'
import { FACT_USES } from '../utils/facts'
import { COVERED, coveredId } from '../utils/datedLines'
import { ASKED_FIELDS } from '../composables/useStillRight'
import { useStudioSite } from '../utils/labels'

const props = defineProps<{
  entries: [string, Field][]
  /** All fields of the entry: the text a field asks about may sit in another group. */
  all: Record<string, Field>
  draft: Record<string, Json | undefined>
  baseline: Record<string, Json | undefined>
  locale: Locale
  locales: readonly Locale[]
  issues: Issue[]
  route?: Partial<Record<Locale, string>>
  /** Every field takes the whole row (the narrow quick-task sheet). */
  stacked?: boolean
}>()
const emit = defineEmits<{ update: [key: string, value: Json | undefined] }>()

const { t } = useI18n()
const { shown: labelText } = useStudioSite()
const questions = inject(ASKED_FIELDS, undefined)
const factUses = inject(FACT_USES, undefined)
/** The texts that quote this field when it is a fact; none for every other field. */
const quotesOf = (key: string) => factUses?.quotes()?.[key]
const covered = inject(COVERED, undefined)
/** What the website shows instead while an exception covers this field (datedLines); empty for every other field. */
const hintOf = (key: string) => covered?.(key) ?? ''
const main = computed(() => props.locales[0] ?? props.locale)
/** The text a choices field asks again about, or undefined. */
const askedKey = (field: Field) => field.type === 'choices' ? field.askAgainWhen : undefined
const showAsk = (key: string) => !!questions?.asks(key) && props.locale === main.value
const askedLabel = (field: Field) => labelText(props.all[askedKey(field)!]!.label)
// One prop list for both branches: a field that asks gets a wrapper for the question, every other field keeps its DOM.
const fieldProps = (key: string, field: Field) => ({
  field, modelValue: props.draft[key], baseline: props.baseline[key], path: key,
  locale: props.locale, locales: props.locales, issues: props.issues, route: props.route,
  hintId: hintOf(key) ? coveredId(key) : undefined,
})
/** The columns a field takes on the 6-column grid. */
function span(field: Field) {
  if (props.stacked) return 'min-w-0 content-start col-span-6'
  if (field.type === 'number' || field.type === 'money' || field.type === 'time') return 'min-w-0 content-start col-span-6 @lg:col-span-2'
  if (field.type === 'choice' && field.options.length > 5) return 'min-w-0 content-start col-span-6 @lg:col-span-2'
  if (field.type === 'date') return 'min-w-0 content-start col-span-6 @lg:col-span-3'
  return 'min-w-0 content-start col-span-6'
}
</script>

<template>
  <!-- The grid is its own size container: the columns follow the form's width, not the window's. Every field spans
       the whole row until the form is 32rem wide. -->
  <div v-if="entries.length" class="@container grid grid-cols-6 gap-x-4 gap-y-5">
    <template v-for="[key, field] in entries" :key="key">
      <div v-if="askedKey(field) !== undefined" v-show="isShown(field, draft)" :class="[span(field), { 'rounded-lg bg-warning/10 p-3': showAsk(key) }]">
        <GinkoField v-bind="fieldProps(key, field)" @update:model-value="emit('update', key, $event)" />
        <p v-if="hintOf(key)" :id="coveredId(key)" class="mt-1.5 text-sm font-medium text-muted-foreground" data-test="covered-hint">{{ hintOf(key) }}</p>
        <div v-if="showAsk(key)" class="check mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-warning">
          <p>{{ t('fields.list.changed', { changed: askedLabel(field), label: labelText(field.label) }) }}</p>
          <Button type="button" variant="outline" size="sm" @click="questions?.confirm(key)">{{ t('fields.list.confirm') }}</Button>
        </div>
      </div>
      <!-- A fact field keeps this wrapper while its uses load or change, so the field is not mounted again (focus, input).
           A field an exception covers gets it too: the form edits the normal value, the hint says what visitors see. -->
      <div v-else-if="factUses?.fields().has(key) || hintOf(key)" v-show="isShown(field, draft)" :class="['grid gap-1.5', span(field)]">
        <GinkoField v-bind="fieldProps(key, field)" @update:model-value="emit('update', key, $event)" />
        <p v-if="hintOf(key)" :id="coveredId(key)" class="text-sm font-medium text-muted-foreground" data-test="covered-hint">{{ hintOf(key) }}</p>
        <FactUses v-if="factUses && quotesOf(key)?.length" :slug="factUses.slug()" :quotes="quotesOf(key)!" />
      </div>
      <GinkoField v-else v-show="isShown(field, draft)" :class="span(field)" v-bind="fieldProps(key, field)" @update:model-value="emit('update', key, $event)" />
    </template>
  </div>
</template>
