<!-- Someone saved fields the person is editing (UI.md 3.2): their value next to the person's input, and the
     choice of one version. A list says row by row what each side added, removed or changed ("Du hast „…“
     hinzugefügt", "Anna hat „…“ entfernt"), and when no row was changed by both, "Beides behalten" keeps
     both. When the other save was the person's own (another window or tab), it says so instead of naming them.
     Used by Alles bearbeiten and Schnell ändern. -->
<script setup lang="ts">
import { useI18n } from '#imports'
import type { Fields, Json, Locale } from '@lupinum/ginko'
import { keyedRowDiffs, mergeKeyedRows, mergeRows, rowDiffs, rowKeysOf, type SiteWeek } from '@lupinum/ginko/internal'
import { GitCompareArrowsIcon } from '@lucide/vue'
import { Alert, AlertDescription, AlertTitle } from '@studio/components/ui/alert'
import { Button } from '@studio/components/ui/button'
import { computed, inject, onMounted, ref, type Ref } from 'vue'
import { displayValue, rowLabel, rowTitle, type Data } from '../utils/content'
import { shownLabel, useStudioSite } from '../utils/labels'
import { isYou, whoText, type Who } from '../utils/who'

const props = defineProps<{
  conflict: { fields: string[]; data: Data; by?: Record<string, Who> }
  draft: Data
  /** The stored values the person started from: the base both sides changed. */
  baseline: Data
  fields: Fields
  /** The language of the values; labels are in `main`. */
  locale: Locale
  main: Locale
  /** "Beides behalten" is possible (useEntryForm.listMerge). */
  canKeepBoth: boolean
  /** The answers only merge and the person saves with the form's own button (Schnell ändern, I1): "Meine Eingaben behalten". */
  mergeOnly?: boolean
  /** A save is on its way: the answers wait for it. */
  busy?: boolean
}>()
const emit = defineEmits<{ keepMine: []; takeTheirs: []; keepBoth: [] }>()
const { t, format } = useI18n()
// The panel stands above the form, and the save that opened it is often pressed far below, on a phone in the sticky bar:
// without this the person sees only that nothing was saved.
const panel = ref<HTMLElement | null>(null)
onMounted(() => {
  panel.value?.scrollIntoView({ block: 'nearest' })
  panel.value?.focus({ preventScroll: true })
})
const { currency } = useStudioSite()
// The site's week (layouts/site.vue): rows of days are named in its order. Before the schema loads, in stored order.
const siteWeek = inject<Ref<SiteWeek | undefined>>('ginko:week', ref(undefined))

const shownField = (key: string) => (props.fields[key] ? shownLabel(props.fields[key]!.label, props.main) : key)
const whoOf = (key: string) => {
  const who = props.conflict.by?.[key]
  return who ? whoText(who, t) : t('entry.conflict.someone')
}

/** Whether the stored side of `key` is the person's own save from another window. */
const yoursElsewhere = (key: string) => isYou(props.conflict.by?.[key])

/** The heading names the person when one person changed every conflicting field, else "jemand". */
const heading = computed(() => {
  const fields = props.conflict.fields.map(shownField).join(', ') || t('entry.conflict.thisEntry')
  if (props.conflict.fields.length && props.conflict.fields.every(yoursElsewhere)) return t('entry.conflict.changedByYou', { fields })
  const names = new Set(props.conflict.fields.map((key) => {
    const who = props.conflict.by?.[key]
    return who && !isYou(who) ? whoText(who, t) : undefined
  }))
  const [only] = names
  return names.size === 1 && only ? t('entry.conflict.changedBy', { who: only, fields }) : t('entry.conflict.changed', { fields })
})

/** A row by its first text column, else "Zeile n" by its place in the first of `lists` that holds it. */
function rowName(key: string, id: string, ...lists: (Json | undefined)[]): string {
  const field = props.fields[key]
  for (const list of lists) {
    const rows = (Array.isArray(list) ? list : []).filter((r): r is Record<string, Json> => typeof r === 'object' && r !== null && !Array.isArray(r))
    // A row without `_id` is `#<index>` (rowDiffs).
    const at = id.startsWith('#') ? Number(id.slice(1)) : rows.findIndex((r) => r._id === id)
    const row = rows[at]
    if (!row) continue
    const named = field?.type === 'list' ? rowTitle(field.of, row, props.locale, { t, format, currency: currency() })?.text : undefined
    return named || t('entry.conflict.row.untitled', { n: at + 1 })
  }
  return id
}

const YOU = { added: 'entry.conflict.row.youAdded', removed: 'entry.conflict.row.youRemoved', changed: 'entry.conflict.row.youChanged' } as const
const THEY = { added: 'entry.conflict.row.theyAdded', removed: 'entry.conflict.row.theyRemoved', changed: 'entry.conflict.row.theyChanged' } as const
const ELSEWHERE = { added: 'entry.conflict.row.otherWindowAdded', removed: 'entry.conflict.row.otherWindowRemoved', changed: 'entry.conflict.row.otherWindowChanged' } as const

/** One line per field; a list or rows field instead gets one line per row each side changed, and one per row both changed. */
const items = computed(() => props.conflict.fields.map((key) => {
  const field = props.fields[key]
  const stored = props.conflict.data[key]
  const mine = props.draft[key]
  if (field?.type === 'list') {
    const base = props.baseline[key]
    const { clashes } = mergeRows(base, mine, stored)
    const lines = [
      ...rowDiffs(base, mine).rows.filter((r) => !clashes.includes(r.id)).map((r) => t(YOU[r.change], { row: rowName(key, r.id, r.change === 'removed' ? base : mine) })),
      ...rowDiffs(base, stored).rows.filter((r) => !clashes.includes(r.id)).map((r) => {
        const row = rowName(key, r.id, r.change === 'removed' ? base : stored)
        return yoursElsewhere(key) ? t(ELSEWHERE[r.change], { row }) : t(THEY[r.change], { who: whoOf(key), row })
      }),
      ...clashes.map((id) => t(yoursElsewhere(key) ? 'entry.conflict.row.clashYou' : 'entry.conflict.row.clash', { row: rowName(key, id, stored, mine, base) })),
    ]
    if (lines.length) return { key, label: shownField(key), lines }
  }
  // A rows field keeps its rows: one line per row each side changed, and one per row both changed.
  if (field?.type === 'rows') {
    const base = props.baseline[key]
    const name = (id: string) => rowLabel(field, id, props.locale, { t, format })
    const order = siteWeek.value ? rowKeysOf(field, siteWeek.value) : []
    const [mineRows, theirRows] = [keyedRowDiffs(base, mine, order).rows.map((r) => r.id), keyedRowDiffs(base, stored, order).rows.map((r) => r.id)]
    const { clashes } = mergeKeyedRows(base, mine, stored)
    const lines = [
      ...mineRows.filter((id) => !clashes.includes(id)).map((id) => t(YOU.changed, { row: name(id) })),
      ...theirRows.filter((id) => !clashes.includes(id)).map((id) => (yoursElsewhere(key) ? t(ELSEWHERE.changed, { row: name(id) }) : t(THEY.changed, { who: whoOf(key), row: name(id) }))),
      ...clashes.map((id) => t(yoursElsewhere(key) ? 'entry.conflict.row.clashYou' : 'entry.conflict.row.clash', { row: name(id) })),
    ]
    if (lines.length) return { key, label: shownField(key), lines }
  }
  const words = { t, format, currency: currency() }
  return { key, label: shownField(key), text: t('entry.conflict.item', { field: shownField(key), stored: field ? displayValue(field, stored, props.locale, words) : '', mine: field ? displayValue(field, mine, props.locale, words) : '' }) }
}))
</script>

<template>
  <div ref="panel" tabindex="-1" class="scroll-my-20 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/80">
  <Alert class="gap-y-2 rounded-lg border-0 bg-warning/10 p-4 [&>svg]:text-warning">
    <GitCompareArrowsIcon aria-hidden="true" />
    <AlertTitle class="line-clamp-none"><strong class="font-semibold">{{ heading }}</strong></AlertTitle>
    <AlertDescription class="grid gap-3 text-foreground/80">
      <ul class="m-0 grid list-disc gap-1 pl-[18px]">
        <li v-for="item in items" :key="item.key">
          <template v-if="item.lines">
            {{ item.label }}
            <ul class="m-0 list-disc pl-[18px]">
              <li v-for="(line, i) in item.lines" :key="i">{{ line }}</li>
            </ul>
          </template>
          <template v-else>{{ item.text }}</template>
        </li>
      </ul>
      <div class="flex flex-wrap gap-2">
        <Button v-if="canKeepBoth" type="button" size="sm" :disabled="busy" @click="emit('keepBoth')">{{ t('entry.conflict.keepBoth') }}</Button>
        <Button type="button" size="sm" :variant="canKeepBoth ? 'outline' : 'default'" :disabled="busy" @click="emit('keepMine')">{{ mergeOnly ? t('entry.conflict.keepInput') : t('entry.conflict.keepMine') }}</Button>
        <Button type="button" size="sm" variant="outline" :disabled="busy" @click="emit('takeTheirs')">{{ t('entry.conflict.takeTheirs') }}</Button>
      </div>
    </AlertDescription>
  </Alert>
  </div>
</template>
