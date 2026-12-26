<!-- One entry of a collection, or a new one (/new). -->
<script setup lang="ts">
import { api } from '#convex/api'
import type { Place } from '@lupinum/ginko/internal'
import { Skeleton } from '@studio/components/ui/skeleton'
import { localDraftKey, readLocalDraft } from '../../../../../composables/useLocalDraft'

definePageMeta({ layout: 'site' })
const route = useRoute()
const { t } = useI18n()
const s = await useSiteData()
const { editable, tasksFor } = allAccess(s)
const key = computed(() => String(route.params.brick))
const id = computed(() => String(route.params.entry))
const brick = computed(() => s.schema.value?.bricks[key.value])
// Only this entry is read: a save of another entry sends this page nothing.
const read = useConvexQuery(api.entries.get, () => (id.value === 'new' ? 'skip' : { site: s.slug.value, entry: id.value }))
// Kept after someone else removes it, so the editor and the person's input stay (N1).
const { entry: kept, removed: keptRemoved } = useKeptEntry(
  () => (id.value === 'new' ? undefined : id.value),
  () => { const e = read.data.value; return e && !e.deleted && e._id === id.value ? e : undefined },
)
// Opened again (a reload) after someone removed it, while this browser still holds unsaved input for it: the editor
// opens on the removed entry with the same banner as above, so the input can be restored and copied out or saved
// with the entry. Browser storage only after mount (no hydration mismatch).
const auth = useConvexAuth()
const mounted = ref(false)
onMounted(() => { mounted.value = true })
const removedWithDraft = computed(() => {
  const e = read.data.value
  const user = auth.user.value?.id
  return mounted.value && e?.deleted && e._id === id.value && user && readLocalDraft(localDraftKey(s.slug.value, user, e._id)) ? e : undefined
})
const entry = computed(() => kept.value ?? removedWithDraft.value)
// Staff change an entry they created with their create task (SPEC 2.7), so the rights depend on the entry.
const access = computed(() => (brick.value ? tasksFor(key.value, brick.value, entry.value) : undefined))
const entryRemoved = computed(() => keptRemoved.value || !!removedWithDraft.value)
/** The entry is still on its way (the answer may still be the one for the entry opened before): placeholders, not "this entry does not exist". */
const answered = computed(() => read.data.value === null || read.data.value?._id === id.value || !!read.error.value)
const loading = computed(() => id.value !== 'new' && !entry.value && !answered.value)
const back = computed(() => ({ to: `/s/${s.slug.value}/all/${key.value}`, label: brick.value ? shownLabel(brick.value.label, s.main.value) : t('site.common.back') }))
const { shown } = useStudioSite()
useHead(() => ({ title: t('site.title.area', { area: brick.value ? shown(brick.value.label) : t('site.fallback.entry') }) }))

// "New page here" in a navigation tree (NavTree) sends its place along: the new page goes there once it exists.
const ops = useOps(s.slug)
const place = computed(() => (typeof route.query.place === 'string' ? placeOf(route.query.place) : undefined))
// "New section" and "New tab" with a new page (NavTree) send the heading along: the page starts it once it exists.
const heading = computed(() => (typeof route.query.heading === 'string' ? headingOf(route.query.heading) : undefined))
let left = false
onBeforeUnmount(() => { left = true })
/** Runs also when the person left while the save was on its way; then it only finishes the page and moves nobody. */
async function created(entryId: string) {
  if (place.value) await ops.placeEntry(entryId, 1, place.value)
  if (heading.value) await ops.setHeading(entryId, 1, heading.value.field, heading.value.locale, heading.value.text)
  if (!left) navigateTo(`/s/${s.slug.value}/all/${key.value}/${entryId}`, { replace: true })
}
function headingOf(json: string): { field: 'section' | 'tab'; text: string; locale: string } | undefined {
  try {
    const h = JSON.parse(json) as Record<string, unknown>
    if ((h.field === 'section' || h.field === 'tab') && typeof h.text === 'string' && h.text.trim() && typeof h.locale === 'string') return { field: h.field, text: h.text, locale: h.locale }
  } catch { /* a hand-edited address: no heading */ }
  return undefined
}
function placeOf(json: string): Place | undefined {
  try {
    const p = JSON.parse(json) as Record<string, unknown>
    const id = (x: unknown) => typeof x === 'string' && x.length > 0
    if (id(p.before)) return { before: p.before as string }
    if (id(p.parent)) return id(p.after) ? { parent: p.parent as string, after: p.after as string } : { parent: p.parent as string }
    if (id(p.after)) return { after: p.after as string }
  } catch { /* a hand-edited address: no place */ }
  return undefined
}
function toList() { navigateTo(back.value.to) }
</script>

<template>
  <AllShell :slug="s.slug.value" :bricks="editable" :current="key" :back="back">
    <p v-if="!brick || brick.kind !== 'collection'" class="text-destructive">{{ t('site.area.missing') }}</p>
    <p v-else-if="!editable.some(([k]) => k === key)" class="text-muted-foreground">{{ t('site.area.noAccess') }}</p>
    <div v-else-if="loading" class="grid max-w-180 gap-4" role="status" :aria-label="t('entry.loading')">
      <Skeleton class="h-7 w-2/3" />
      <Skeleton class="h-10" />
      <Skeleton class="h-24" />
    </div>
    <p v-else-if="id !== 'new' && !entry" class="text-destructive">{{ t('site.entry.missing') }}</p>
    <EntryEditor
      v-else-if="s.site.value && s.schema.value"
      :key="id"
      :site="s.site.value" :schema="s.schema.value" :brick-key="key" :brick="brick" :entry="entry"
      :tasks="access?.all ? undefined : access"
      :can-remove="!!access && (access.all || !!access.remove)"
      :removed="entryRemoved"
      :place="id === 'new' ? place : undefined"
      @created="created" @removed="toList"
    />
  </AllShell>
</template>
