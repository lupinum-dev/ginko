<!-- What a change did, field by field (UI.md 10.5): "Before" and "After" in the words of the list
     (displayValue). Long text shows only the changed paragraphs, a rich text its changed blocks formatted (a heading
     as a heading, a bullet as a bullet, a picture as a thumbnail), each with a visible − / + in front so the change
     does not depend on colour. Shared by the groups of Changes. -->
<script setup lang="ts">
import { api } from '#convex/api'
import { useI18n } from '#imports'
import type { Fields, Json, Locale } from '@lupinum/ginko'
import { fileRefOf, isShown, isTranslatable, ordered } from '@lupinum/ginko/internal'
import { GinkoMarkdown } from '@lupinum/ginko/vue'
import { computedAsync } from '@vueuse/core'
import { computed, defineComponent, h } from 'vue'
import { displayValue, rowLabel, rowTitle } from '../utils/content'
import { markdownDiff, pictureIdsOf, type BlockChange } from '../utils/markdownDiff'
import { paragraphDiff } from '../utils/paragraphDiff'
import { useStudioSite } from '../utils/labels'
import type { DiffField } from '../utils/review'

/** `site`: for the thumbnails of pictures in rich texts; without it a picture shows its description only. `split`: a
 *  plain value shows Before and After side by side once the diff is wide enough, on an inset surface (Review). */
const props = defineProps<{ diff: readonly DiffField[]; fields?: Fields; locale: Locale; site?: string; split?: boolean }>()
const { t, format } = useI18n()
const { shown, currency } = useStudioSite()

interface Unit { tag?: string; before: Json | null; after: Json | null }

const LONG = new Set(['longtext', 'markdown'])

const items = computed(() => props.diff.map((d) => {
  const units: Unit[] = d.locales ? d.locales.map((l) => ({ tag: l.locale.toUpperCase(), before: l.before, after: l.after })) : [{ before: d.before, after: d.after }]
  return { d, units: d.locales && d.locales.length === 1 && d.locales[0]!.locale === props.locale ? units.map((u) => ({ ...u, tag: undefined })) : units }
}))

/** A value like in the list; a field the schema no longer has shows plain text, or "changed" for anything bigger. */
function show(d: DiffField, value: Json | null): string {
  const field = props.fields && Object.hasOwn(props.fields, d.field) ? props.fields[d.field] : undefined
  if (field) return displayValue(field, value, props.locale, { t, format, currency: currency() })
  if (value === null || value === '') return t('ops.value.empty')
  return typeof value === 'string' || typeof value === 'number' ? String(value) : t('ops.value.changed')
}

type RowDiff = NonNullable<DiffField['rows']>[number]
interface Cell { key: string; label: string; before?: string; after?: string; kept?: boolean }

function columnsOf(d: DiffField): Fields {
  const field = props.fields && Object.hasOwn(props.fields, d.field) ? props.fields[d.field] : undefined
  return field?.type === 'list' || field?.type === 'rows' ? field.of : {}
}

const filled = (value: Json | undefined) => value !== undefined && value !== null && value !== ''

/**
 * The languages a list or rows field is shown in: each language that has text in its translatable cells, the main one
 * first, each tagged as a root field's language is (slice 4, R3). Only the main language, or no text: once, untagged.
 */
function rowLocales(d: DiffField): { locale: Locale; tag?: string }[] {
  const columns = columnsOf(d)
  const texts = Object.keys(columns).filter((key) => isTranslatable(columns[key]!))
  const found = new Set<string>()
  for (const row of d.rows ?? []) {
    for (const side of [row.before, row.after]) {
      const data = (side ?? {}) as Record<string, Json>
      for (const key of texts) {
        const value = data[key]
        if (value && typeof value === 'object' && !Array.isArray(value)) for (const [locale, text] of Object.entries(value)) if (filled(text)) found.add(locale)
      }
    }
  }
  const locales = [...(found.has(props.locale) ? [props.locale] : []), ...[...found].filter((l) => l !== props.locale).sort()]
  if (locales.length === 0 || (locales.length === 1 && locales[0] === props.locale)) return [{ locale: props.locale }]
  return locales.map((locale) => ({ locale, tag: locale.toUpperCase() }))
}

/** One cell value of a row: a text in `locale`, any other value as in the main language; a column the schema no longer has shows plain text. */
function cellText(columns: Fields, key: string, value: Json | undefined, locale: Locale): string {
  if (Object.hasOwn(columns, key)) return displayValue(columns[key]!, value ?? null, isTranslatable(columns[key]!) ? locale : props.locale, { t, format, currency: currency() })
  return value === undefined || value === null || value === '' ? t('ops.value.empty') : typeof value === 'string' || typeof value === 'number' ? String(value) : t('ops.value.changed')
}

/** A changed row by its name (first text column, else the item label): its changed cells as old → new, then its other
 *  shown, filled cells as they stay (the allergens next to a new dish). Added and removed rows list their filled cells.
 *  Cells follow the columns' order in the form (`ordered`), not the sorted keys of the stored data. */
function rowView(d: DiffField, row: RowDiff, locale: Locale) {
  const columns = columnsOf(d)
  const list = props.fields && Object.hasOwn(props.fields, d.field) ? props.fields[d.field] : undefined
  const data = (row.after ?? row.before) as Record<string, Json> | null
  // A row of a rows field is named by its row ("Montag"); a list row by its first text column.
  const named = list?.type === 'rows' ? undefined : rowTitle(columns, row.before ?? row.after, locale, { t, format, currency: currency() })
  const title = list?.type === 'rows' ? rowLabel(list, row.id, props.locale, { t, format }) : named?.text || (list?.type === 'list' ? shown(list.itemLabel) : '')
  const label = (key: string) => (Object.hasOwn(columns, key) ? shown(columns[key]!.label) : key)
  const cells: Cell[] = row.change === 'changed' ? changedCells(columns, row, named?.key, label, locale) : ordered(columns).map(([key]) => key).filter((key) => key !== named?.key && data && filled(data[key])).map((key) => ({ key, label: label(key), after: cellText(columns, key, data![key], locale) }))
  return { id: row.id, change: row.change, title, cells }
}

function changedCells(columns: Fields, row: RowDiff, titleKey: string | undefined, label: (key: string) => string, locale: Locale): Cell[] {
  const before = (row.before ?? {}) as Record<string, Json>
  const after = (row.after ?? {}) as Record<string, Json>
  const changed = new Set((row.fields ?? []).filter((k) => k !== '_id'))
  const keys = [...ordered(columns).map(([k]) => k), ...[...changed].filter((k) => !Object.hasOwn(columns, k))]
  return keys.flatMap((key): Cell[] => {
    if (changed.has(key)) return [{ key, label: label(key), before: cellText(columns, key, before[key], locale), after: cellText(columns, key, after[key], locale) }]
    const column = columns[key]
    if (key === '_id' || key === titleKey || !column || column.retired || !isShown(column, after) || (!filled(before[key]) && !filled(after[key]))) return []
    return [{ key, label: label(key), after: cellText(columns, key, after[key], locale), kept: true }]
  })
}

const asText = (value: Json | null): string => (typeof value === 'string' ? value : '')
const isLong = (d: DiffField, u: Unit) => LONG.has(d.kind) && (typeof u.before === 'string' || u.before === null) && (typeof u.after === 'string' || u.after === null)
const isRich = (d: DiffField, u: Unit) => d.kind === 'markdown' && isLong(d, u)

// Rich texts: their changed blocks per field and language, parsed in the browser. Empty until parsed.
const blocks = computedAsync(async () => {
  const out = new Map<string, BlockChange[]>()
  for (const { d, units } of items.value) {
    for (const [i, u] of units.entries()) if (isRich(d, u)) out.set(`${d.field}:${i}`, await markdownDiff(asText(u.before), asText(u.after)))
  }
  return out
}, new Map<string, BlockChange[]>())
const pictureIds = computed(() => [...new Set([...blocks.value.values()].flatMap(pictureIdsOf))])
const pictures = useConvexQuery(api.uploads.urls, () => (props.site && pictureIds.value.length ? { site: props.site, ids: pictureIds.value } : 'skip'))

/** A picture in a rich text: a small thumbnail of the library file and its description, never its file id. */
const DiffPicture = defineComponent({
  props: { src: { type: String, default: '' }, alt: { type: String, default: '' } },
  setup(p) {
    return () => {
      const id = fileRefOf(p.src)
      const url = id ? pictures.data.value?.[id]?.url : undefined
      return h('span', { class: 'inline-grid max-w-full gap-1 align-top' }, [
        url ? h('img', { src: url, alt: '', class: 'h-24 w-auto max-w-full rounded-sm border object-cover' }) : null,
        h('span', { class: 'text-xs text-muted-foreground' }, p.alt || t('changes.diff.picture')),
      ])
    }
  },
})
/** A link shows as underlined text: the history never navigates. */
const DiffLink = defineComponent({
  props: { href: { type: String, default: '' } },
  setup: (_, { slots }) => () => h('span', { class: 'underline underline-offset-2' }, slots.default?.()),
})
const richParts = { img: DiffPicture, a: DiffLink }
</script>

<template>
  <div :class="['grid gap-3', split && '@container']">
    <section v-for="{ d, units } in items" :key="d.field" class="grid gap-1.5">
      <h4 class="font-semibold">{{ d.label }}</h4>
      <template v-if="!d.rows">
        <div v-for="(u, i) in units" :key="i" :class="['grid gap-1 rounded-md', !split ? 'border bg-card px-3 py-2' : isLong(d, u) ? '' : 'bg-muted/50 px-3 py-2']">
          <p v-if="u.tag" class="text-sm font-medium text-muted-foreground">{{ u.tag }}</p>
          <div v-if="isRich(d, u)" class="grid gap-1">
            <template v-for="(b, n) in blocks.get(`${d.field}:${i}`) ?? []" :key="n">
              <del v-if="b.kind === 'removed'" class="rich flex gap-2 rounded-sm bg-destructive/8 px-2 py-1">
                <span class="shrink-0">−</span>
                <Suspense><GinkoMarkdown class="min-w-0" :value="b.tree" :components="richParts" /></Suspense>
              </del>
              <ins v-else class="rich flex gap-2 rounded-sm bg-success/10 px-2 py-1 no-underline">
                <span class="shrink-0">+</span>
                <Suspense><GinkoMarkdown class="min-w-0" :value="b.tree" :components="richParts" /></Suspense>
              </ins>
            </template>
          </div>
          <div v-else-if="isLong(d, u)" class="grid gap-1">
            <p v-for="(p, n) in paragraphDiff(asText(u.before), asText(u.after))" :key="n">
              <del v-if="p.kind === 'removed'" class="block rounded-sm bg-destructive/8 px-2 py-1">− {{ p.text }}</del>
              <ins v-else class="block rounded-sm bg-success/10 px-2 py-1 no-underline">+ {{ p.text }}</ins>
            </p>
          </div>
          <dl v-else :class="['grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5', split && '@md:grid-flow-col @md:grid-cols-2 @md:grid-rows-[auto_auto] @md:max-w-md @md:gap-x-6']">
            <dt :class="['text-muted-foreground', split && '@md:text-[13px]']">{{ t('changes.diff.before') }}</dt>
            <dd>{{ show(d, u.before) }}</dd>
            <dt :class="['text-muted-foreground', split && '@md:text-[13px]']">{{ t('changes.diff.after') }}</dt>
            <dd class="font-medium">{{ show(d, u.after) }}</dd>
          </dl>
        </div>
      </template>
      <div v-for="(lang, n) in d.rows?.length || d.reordered ? rowLocales(d) : []" :key="lang.locale" :class="['grid gap-1.5 rounded-md px-3 py-2 text-sm', split ? 'bg-muted/50' : 'border bg-card']">
        <p v-if="lang.tag" class="font-medium text-muted-foreground">{{ lang.tag }}</p>
        <ul class="grid gap-1.5">
        <li v-for="r in d.rows?.map((row) => rowView(d, row, lang.locale))" :key="r.id" class="grid gap-0.5">
          <p :class="r.change === 'removed' ? 'text-muted-foreground' : 'font-medium'">
            <del v-if="r.change === 'removed'">− {{ r.title }}</del>
            <template v-else>{{ r.change === 'added' ? '+ ' : '' }}{{ r.title }}</template>
          </p>
          <p v-for="c in r.cells" :key="c.key" class="flex min-w-0 flex-wrap gap-x-1 pl-3" :title="c.before !== undefined ? `${c.label}: ${c.before} → ${c.after}` : `${c.label}: ${c.after}`">
            <span class="shrink-0 text-muted-foreground">{{ `${c.label}: ` }}</span>
            <template v-if="c.before !== undefined">
              <span class="max-w-full truncate text-muted-foreground line-through">{{ `${c.before} ` }}</span>
              <span class="shrink-0">{{ `→ ` }}</span>
              <span class="min-w-0 break-words font-medium">{{ c.after }}</span>
            </template>
            <span v-else :class="['truncate', c.kept && 'text-muted-foreground']">{{ c.after }}</span>
          </p>
        </li>
        <li v-if="d.reordered && n === 0">{{ t('changes.diff.reordered') }}</li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* A rich text block in the diff: compact, like the list's text, with headings and lists that still read as such. */
.rich :deep(.comark-content > *) { margin: 0; }
.rich :deep(:is(h1, h2, h3, h4, h5, h6)) { font-weight: 600; }
.rich :deep(h1), .rich :deep(h2) { font-size: 1.125rem; line-height: 1.4; }
.rich :deep(h3) { font-size: 1rem; }
.rich :deep(:is(ul, ol)) { padding-left: 1.25rem; }
.rich :deep(ul) { list-style: disc; }
.rich :deep(ol) { list-style: decimal; }
.rich :deep(blockquote) { border-left: 2px solid var(--border); padding-left: 0.75rem; }
.rich :deep(code) { border-radius: 0.25rem; background: var(--muted); padding: 0 0.25rem; font-family: ui-monospace, monospace; font-size: 0.9em; }
.rich :deep(pre) { overflow-x: auto; white-space: pre-wrap; font-family: ui-monospace, monospace; font-size: 0.875rem; }
/* A removed block is struck through to its last line, also inside the rendered text. */
del.rich :deep(.comark-content) { text-decoration: line-through; }
</style>
