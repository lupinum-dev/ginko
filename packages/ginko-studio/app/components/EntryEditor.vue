<!-- Alles bearbeiten (UI.md 4): every field of one entry, the language switch with translation status, Save, and the
     preview. Same engine as the tasks. Phones: a sticky save bar at the bottom, the preview under the form. Wide
     screens (design A): Save, Preview and the save state in the panel's top bar; from 1280px a right column with the
     status (publishing) and the entry's address, picture and search fields; with the preview open the area list folds
     away and the form and the preview share the panel. -->
<script setup lang="ts">
import type { Brick, CollectionBrick, Fields, Json, Label as LabelText, Locale } from '@lupinum/ginko'
import { SITE_BUDGET, defaultsFor, entryBytes, entryPeriod, isShown, ordered, routeUrls, slugKeyOf, textIn, todayIn, treeFields, treeOf, untranslatedMode, urlsFor, shownUntil, statusOf, type Place, type Schema } from '@lupinum/ginko/internal'
import type { Entry } from '../composables/useSiteData'
import { api } from '#convex/api'
import { draftSlugs, formatDay, hasTranslation, hidesUntranslated, languageName, leafTranslation, leafValue, missingNote, pageOf, previewFileIds, publishQuestion, publishWaits, publishedOnAhead, taskRef, titleOf, translationLines, type Data, type Task } from '../utils/content'
import { COVERED, coveredHint, type DatedRow } from '../utils/datedLines'
import { shownLabel } from '../utils/labels'
import { msToZoned, scheduleProblem, whenText } from '../utils/when'
import { useTextOf } from '../composables/useTextOf'
import { sizeText } from '../utils/size'
import { isModKey } from '../utils/keys'
import { shrunkHint, shrunkTexts } from '../utils/shrunk'
import { isProposal, opErrorOf } from '../composables/useOps'
import { messageOf } from '../utils/messageOf'
import { TRANSLATION, useToday } from '@lupinum/ginko-editor'
import { RadioGroup, RadioGroupItem } from '@studio/components/ui/radio-group'
import { Label } from '@studio/components/ui/label'
import { RADIO_CARD } from './fields/sizes'
import { periodDays, repeatsOf, type FreePeriod } from '../utils/periods'
import { useFreePeriods } from '../composables/useFreePeriods'
import { SLUG_CHANGE } from '../utils/slugChange'
import { EllipsisIcon, EyeIcon, EyeOffIcon } from '@lucide/vue'
import WhyNotPublic from './WhyNotPublic.vue'
import EntryGoneBanner from './EntryGoneBanner.vue'
import LocalDraftOffer from './LocalDraftOffer.vue'
import ConflictPanel from './ConflictPanel.vue'
import EntryRemoveDialog from './EntryRemoveDialog.vue'
import EntryPublishPanel from './EntryPublishPanel.vue'
import DatedNotices from './DatedNotices.vue'
import LanguageSwitch from './LanguageSwitch.vue'
import SplitHandle from './SplitHandle.vue'
import { rememberEntry } from '../composables/useRecentEntries'
import { rowView } from '../utils/rowView'
import EntryFields from './EntryFields.vue'
import { groupFields, type FieldGroup } from '../utils/groups'
import { refDebounced, useElementSize, useMediaQuery } from '@vueuse/core'
import { useBottomBar } from '../composables/useBottomBar'
import { siteOrigin } from '../utils/origin'
import { provideSiteIcons } from '../composables/useSiteIcons'
import { provideSiteRefs } from '../composables/useSiteRefs'
import { provideFactUses } from '../composables/useFacts'
import { useCrumbs, usePanelBar } from '../composables/usePageHeader'
import { useAreaList } from '../composables/useAreaList'
import { focusText, previewPageOf } from '../utils/previewPage'
import { Button } from '@studio/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@studio/components/ui/dropdown-menu'
import { Badge } from '@studio/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@studio/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@studio/components/ui/tabs'

const props = defineProps<{
  /** `release`: the site's last release, null before the first (nothing of it is online yet). */
  site: { slug: string; url: string; previewOrigins: string[]; schemaRev: number; contentRev: number; name: string; release: object | null }
  schema: Schema
  brickKey: string
  brick: Brick
  /** None = a new entry of a collection. */
  entry?: Entry
  /**
   * Staff work through tasks (SPEC 2.7): the task refs that allow saving, creating and removing here, the fields the
   * save task covers (none: every field), and the tasks of this brick they hold. `saveFor` picks the task of one save
   * by the fields it changes (an entry they created, useAll.ts). Owners pass none.
   */
  tasks?: { save?: string; saveFor?: (roots: readonly string[]) => string | undefined; fields?: readonly string[]; create?: string; remove?: string; held?: readonly Task[]; withYes?: readonly string[] }
  canRemove: boolean
  /** Someone removed `entry` while it was open (useKeptEntry): the form keeps the input and offers a way out. */
  removed?: boolean
  /**
   * Called after a removal, and after "Verwerfen" on an entry someone else removed. A prop, not an emit:
   * a caller without a kept entry unmounts this editor when the entry leaves the live list, before the
   * mutation returns, and an unmounted component's emits go nowhere.
   */
  onRemoved?: () => void
  /** Called with the entry this form made. A prop for the same reason: the person may leave while the save is on its way. */
  onCreated?: (entry: string) => void
  /** Where a new page of a navigation tree goes ("New page here" in NavTree); none: at the end. */
  place?: Place
}>()
const { t, format, locale: uiLocale } = useI18n()

const main = computed(() => props.schema.locales[0]!)
// Ref fields list the entries of their target brick by title.
provideSiteRefs(() => props.site.slug, () => props.schema, () => main.value)
provideSiteIcons(() => props.site.slug)
// Fact fields say which texts quote them (EntryFields).
provideFactUses(() => props.site.slug, () => props.schema, () => props.brickKey)
// A field an exception covers today says what the website shows instead, as in the task sheet (EntryFields, L11). The
// same query as the notices (DatedNotices), so one subscription serves both.
const { data: datedRows } = useConvexQuery(api.datedChanges.list, () => (props.entry && !props.removed ? { site: props.site.slug, entry: props.entry._id, ...(props.tasks?.save ? { task: props.tasks.save } : {}) } : 'skip' as const), { server: false })
const holdingRows = computed<DatedRow[]>(() => (datedRows.value ?? []).filter((c) => !c.stopped).map((c) => ({ id: c.id, from: c.from, until: c.until, holds: c.holds === true, fields: c.fields, values: c.values as Data })))
provide(COVERED, (key: string) => coveredHint(holdingRows.value, key, props.brick.fields, main.value, { t, format, currency: props.schema.currency }))
// A link from a translation badge opens the entry in that language (?lang=en).
const wantedLocale = String(useRoute().query.lang ?? '')
const locale = ref<Locale>(props.schema.locales.includes(wantedLocale) ? wantedLocale : main.value)
const foreign = computed(() => locale.value !== main.value)

/**
 * All live fields; a new entry has no slug yet; a foreign language shows only translatable ones, and the address the
 * page has there (display only: the form never sends a slug, the server makes it from the translated title).
 */
const navTree = computed(() => treeOf(props.brick))
const placeFields = computed(() => new Set(navTree.value ? treeFields(navTree.value) : []))
const fields = computed<Fields>(() => Object.fromEntries(ordered(props.brick.fields).filter(([key, f]) => {
  if (f.retired) return false
  if (!props.entry && f.type === 'slug') return false
  // A navigation tree places its pages itself (NavTree; NavPlace shows where).
  if (placeFields.value.has(key)) return false
  if (props.entry && props.tasks?.fields && !props.tasks.fields.includes(key)) return false
  if (foreign.value) return hasTranslation(f) || (f.type === 'slug' && props.brick.kind === 'collection' && !!props.brick.route?.[locale.value])
  return true
})))

const form = useEntryForm({
  site: computed(() => props.site.slug),
  brickKey: () => props.brickKey,
  brick: () => props.brick,
  fields: () => fields.value,
  entry: () => props.entry,
  main: () => main.value,
  locale: () => locale.value,
  task: (roots) => (!props.entry ? props.tasks?.create : roots && props.tasks?.saveFor ? props.tasks.saveFor(roots) : props.tasks?.save),
  removeTask: () => props.tasks?.remove,
  draft: () => props.entry?.state === 'draft',
  timeZone: () => props.schema.timeZone,
  removed: () => !!props.removed,
  // A local copy made in another language is restored in that language (its texts belong there).
  otherLocale: async (next) => {
    if (!props.schema.locales.includes(next)) return false
    if (dirty.value) {
      useToast().show(t('entry.saveBeforeLanguage'), { tone: 'err' })
      return false
    }
    locale.value = next
    await nextTick()
    return true
  },
})
const { draft, baseline, issues, fieldIssues, problem, conflict, busy, offline, waiting, dirty, confirm, localOffer } = form

/**
 * A new entry starts like the brick's standard add task (id `add`, D85) in Schnell ändern: its title and its prefill
 * (e.g. today's date). Other create tasks, such as "Heute ausgebucht", fill in values for their own case only. Staff
 * get it only when it is the create task they work with.
 */
const createTask = computed(() => {
  if (props.entry || props.brick.kind !== 'collection') return undefined
  const add = props.brick.tasks?.find((task): task is Extract<Task, { kind: 'create' }> => task.id === 'add' && task.kind === 'create')
  if (!add || (props.tasks && props.tasks.create !== taskRef(props.brickKey, add))) return undefined
  return add
})
const createPrefill = useConvexQuery(api.tasks.prefill, () => (createTask.value ? { site: props.site.slug, task: taskRef(props.brickKey, createTask.value) } : 'skip'), { server: false })
/** The server resolves the prefill (tokens such as @today in the site's time zone); only fields of this form. */
const prefilled = computed<Record<string, Json>>(() => {
  const values = createTask.value ? createPrefill.data.value : undefined
  if (!values || typeof values !== 'object' || Array.isArray(values)) return {}
  return Object.fromEntries(Object.entries(values).filter(([key]) => key in fields.value))
})

// A repeating collection (`repeats`): the start is never a field. An entry names its period in the title; a new one
// takes a free period (the running or the coming one without an entry, rule 2), the first by default.
const repeats = computed(() => repeatsOf(props.brick))
const today = useToday(() => props.schema.timeZone)
const free = useFreePeriods({ site: () => props.site.slug, schema: () => props.schema, key: () => props.brickKey, today: () => today.value })
const freeStart = () => (repeats.value && free.value?.[0] ? { [repeats.value.start]: free.value[0].start } : {})
/** "Diese Woche, 23. bis 29. Nov." for the choice of a new entry. */
const pickText = (p: FreePeriod) => t(p.which === 'current' ? 'period.pickThis' : 'period.pickNext', { days: periodDays(p, uiLocale.value, today.value) })
function start() {
  form.load(props.entry ? { ...props.entry.data } : { ...defaultsFor(fields.value, props.schema.week), ...prefilled.value, ...freeStart() })
}
/** A new entry, or one without a week (a copy, P-14): the person picks the week, and nothing is saved without one (P-6). */
const weekless = computed(() => !!repeats.value && (!props.entry || (props.entry.data as Record<string, unknown>)[repeats.value.start] === undefined))
/** A problem with the start (missing here, or the server's: the week is taken, no first day) marks the choice. */
const startIssue = computed(() => (repeats.value ? fieldIssues.value.find((i) => i.path === repeats.value!.start && !i.note) : undefined))
/** Before any save: true when a week is chosen or none is needed; else the choice says what is missing and nothing is sent. */
function weekChosen(): boolean {
  const key = repeats.value?.start
  if (!key || !weekless.value || draft.value[key] !== undefined) return true
  const label = shownLabel(props.brick.fields[key]!.label, main.value)
  form.issues.value = [...form.issues.value.filter((i) => i.path !== key), { path: key, code: 'REQUIRED', message: messageOf({ key: 'issues.fieldMissing', params: { label } }) }]
  void nextTick(() => document.querySelector<HTMLElement>('[data-test="period-pick"] [role="radio"]')?.focus())
  return false
}
start()
// The free periods load after the form opened: the first one is where a new entry starts, unless the person typed.
watch(() => free.value?.[0]?.start, () => { if (!props.entry && !dirty.value) start() })
// The prefill arrives after the form opened: it fills the new form unless the person has typed already.
watch(prefilled, () => { if (!props.entry && !dirty.value) start() })
// Another entry opened, or a language switch with nothing unsaved: start from the stored state.
watch(() => props.entry?._id, start)
watch(locale, () => { if (!dirty.value) start() })
/** Unsaved input blocks the switch. The reason shows when the person tries (a toast, so the layout stays put). */
function switchLanguage(next: Locale) {
  if (next === locale.value) return
  if (dirty.value) return useToast().show(t('entry.saveBeforeLanguage'), { tone: 'err' })
  locale.value = next
}

const storedAt = (path: string) => leafValue(props.entry?.data, path)
const draftAt = (path: string) => leafValue(draft.value, path)

/** Translation state of one translatable leaf in the foreign language (top level or inside a list row). */
function translation(path: string): 'missing' | 'stale' | 'fine' | undefined {
  if (!foreign.value) return undefined
  const value = draftAt(path)
  const stored = storedAt(path) as Record<string, unknown> | undefined
  return leafTranslation({
    draft: value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined,
    locale: locale.value,
    main: main.value,
    storedMain: stored?.[main.value],
    storedForeign: stored?.[locale.value],
    print: props.entry?.prints[path]?.[locale.value],
    confirmed: confirm.value.includes(path),
  })
}
/** Whether the stored entry has missing or outdated texts in language `l` (a dot on the language switch). */
function gapIn(l: Locale) {
  const gap = l === main.value ? undefined : props.entry?.translation?.[l]
  return !!gap && gap.missing.length + gap.outdated.length > 0
}
function confirmTranslation(path: string) {
  if (!confirm.value.includes(path)) confirm.value = [...confirm.value, path]
}

/** The main-language text shown above a translation: all of it, Markdown as written (the field shows it rich). */
function sourceText(path: string): string {
  const value = storedAt(path) as Record<string, unknown> | undefined
  const text = value?.[main.value]
  return typeof text === 'string' ? text : ''
}

// The links open the local site on a local platform (the platform's host decides, the same on server and client).
const platformHost = useRequestURL().hostname
// After mount: the server knows no screen width, so the website link of `onWebsite` waits for the browser.
const mounted = ref(false)
onMounted(() => { mounted.value = true })
/** The entry's page in the open language: none while it is not translated there; a link only while the website shows it. */
function address() {
  if (!props.entry || props.brick.kind !== 'collection') return undefined
  const page = pageOf(props.schema, props.brickKey, props.brick, props.entry, locale.value, { released: !!props.site.release, today: todayIn(props.schema.timeZone) })
  if (!page) return undefined
  return page.online ? { path: page.path, href: `${siteOrigin(props.site, platformHost)}${page.path}` } : { path: page.path }
}

// A confirmed leaf whose row was removed meanwhile would make the save INVALID: drop it (Astra 11).
watch(draft, () => {
  const kept = confirm.value.filter((path) => draftAt(path) !== undefined)
  if (kept.length !== confirm.value.length) confirm.value = kept
}, { deep: true })

// What the website shows in the open foreign language now (the stored entry; none for a draft), for the notes under
// untranslated fields and the lines under the language switch. The server decides it (lib/translation.ts).
const storedTranslation = computed(() => (foreign.value ? props.entry?.translation?.[locale.value] : undefined))
const languageNames = computed(() => ({ lang: languageName(locale.value, uiLocale.value), main: languageName(main.value, uiLocale.value) }))
const translationState = computed(() => translationLines(storedTranslation.value, t, languageNames.value))

// Lists show the same state per cell (Phase 11: confirming translations inside lists).
provide(TRANSLATION, {
  state: translation, source: sourceText, confirm: confirmTranslation, mainName: () => languageNames.value.main,
  missingNote: (leaf) => missingNote(storedTranslation.value, leaf, t, languageNames.value, hidesUntranslated(props.brick, leaf) ? title.value : undefined),
  // Changes, for this entry, shows the main-language text before and after each of its changes.
  changesUrl: () => (props.entry ? `/s/${props.site.slug}/changes?entry=${props.entry._id}` : undefined),
  address,
})

// Owners and admins (no tasks) change a saved entry's address; the old one forwards to the new one (entries.changeSlug).
const changeSlug = useConvexMutation(api.entries.changeSlug)
provide(SLUG_CHANGE, {
  enabled: () => !!props.entry && !props.tasks && props.brick.kind === 'collection' && !!props.brick.route,
  live: () => props.entry?.state === 'live',
  change: async (l, slug) => {
    if (!props.entry) return
    await changeSlug.mutate({ site: props.site.slug, opId: crypto.randomUUID(), entry: props.entry._id, locale: l, slug })
  },
})

const shown = (label: LabelText) => shownLabel(label, main.value)
/**
 * Staff without a right to change this entry (no edit task, and not one they created with their create task): the
 * form shows no fields and no Speichern, but a note that says why and whom to ask. Vorschau, Mehr and publishing stay.
 */
const readOnly = computed(() => !!props.entry && !!props.tasks && !props.tasks.save)
const readOnlyNote = computed(() => props.tasks?.held?.some((task) => task.kind === 'create')
  ? t('entry.readOnlyOthers')
  : t('entry.readOnly', { area: shown(props.brick.label), tasks: (props.tasks?.held ?? []).map((task) => shown(task.label)).join(', ') }))
const title = computed(() => {
  if (props.brick.kind === 'single') return shown(props.brick.label)
  const period = props.entry && repeats.value ? entryPeriod(repeats.value, props.schema.week, props.entry.data as Record<string, unknown>) : undefined
  if (period) return t('period.week', { days: periodDays(period, uiLocale.value, today.value) })
  if (props.entry) return titleOf(props.brick, props.entry.data, main.value)
  return createTask.value ? shown(createTask.value.label) : t('entry.newIn', { brick: shown(props.brick.label) })
})
const savedOnce = ref(false)
const formEl = ref<HTMLFormElement | null>(null)
// A fixed id: Vue's useId differs between server and client behind Nuxt's async layout (hydration warning). One editor per page.
const formId = 'entry-editor-form'

// Wide screens remember whether the preview was open (per browser; storage can be missing or refused). Phones start
// closed: there the preview sits under the long form.
const PREVIEW_OPEN = 'ginko:preview-open'
const showPreview = ref(false)
function togglePreview() {
  showPreview.value = !showPreview.value
  if (bar.value) try { localStorage.setItem(PREVIEW_OPEN, showPreview.value ? '1' : '0') } catch { /* not remembered */ }
}
// Wide screens: the panel's top bar takes Save and Preview; the crumbs say where the entry is.
const bar = usePanelBar()
onMounted(() => {
  if (!bar.value) return
  try { if (localStorage.getItem(PREVIEW_OPEN) === '1') showPreview.value = true } catch { /* closed */ }
})
const areaList = useAreaList()
watch([bar, showPreview], ([wide, open]) => areaList.foldFor(wide && open), { immediate: true })
onBeforeUnmount(() => areaList.foldFor(false))
const split = computed(() => bar.value && showPreview.value)
// The form's width next to the preview: dragged with the handle, remembered per browser. The form keeps at least
// 24rem and the preview at least 22rem; without a choice the form takes 40rem (or less on a narrow panel).
const SPLIT_WIDTH = 'ginko:preview-split'
const FORM_MIN = 384
const PREVIEW_MIN = 352
const FORM_DEFAULT = 640
const editorEl = ref<HTMLElement | null>(null)
const { width: editorWidth } = useElementSize(editorEl)
const chosenWidth = ref<number>()
onMounted(() => {
  try { const w = Number(localStorage.getItem(SPLIT_WIDTH)); if (w > 0) chosenWidth.value = w } catch { /* no choice yet */ }
})
const formMax = computed(() => Math.max(FORM_MIN, editorWidth.value - PREVIEW_MIN))
const formWidth = computed(() => Math.min(formMax.value, Math.max(FORM_MIN, chosenWidth.value ?? FORM_DEFAULT)))
function resizeForm(width: number) {
  chosenWidth.value = Math.min(formMax.value, Math.max(FORM_MIN, width))
  try { localStorage.setItem(SPLIT_WIDTH, String(Math.round(chosenWidth.value))) } catch { /* not remembered */ }
}
function resetForm() {
  chosenWidth.value = undefined
  try { localStorage.removeItem(SPLIT_WIDTH) } catch { /* nothing stored */ }
}
// Before sideMode: with the panel bar already shown (a move within the Studio), the tab watcher below reads it during setup.
// Drafts (SPEC 15): a new entry of a collection is saved without going online; "Veröffentlichen …" puts it online now
// or at a time; a live entry of a collection can be taken back to a draft. A single is always online.
const timeZone = computed(() => props.schema.timeZone)
const offlineable = computed(() => props.brick.kind === 'collection')
const state = computed(() => props.entry?.state ?? 'live')
// A stored entry asks the one status (D113); a new entry of a collection starts as a draft.
const isDraft = computed(() => (props.entry ? statusOf(props.brick, { data: props.entry.data, state: state.value }, todayIn(timeZone.value), props.schema.week).now === 'draft' : offlineable.value))
/**
 * Save without publishing: on every live entry and single, Speichern keeps the changes unpublished; Veröffentlichen
 * puts them live (now, or from a later day as a dated change), Verwerfen goes back to the version on the website.
 */
const pending = computed(() => (state.value === 'live' ? props.entry?.pending : undefined))
const keepsChanges = computed(() => !!props.entry && state.value === 'live')
/**
 * A plan that did not go online (D103, R15): when it was planned and why it stopped, in the Studio's language (the
 * server sends the cause as a catalog message). Only a draft has one; publishing or planning again clears it.
 */
const textOfMsg = useTextOf(() => ({ timeZone: props.schema.timeZone, main: props.schema.locales[0] }))
const stoppedLine = computed(() => {
  const stopped = state.value === 'draft' ? props.entry?.stopped : undefined
  if (!stopped) return ''
  const reason = stopped.cause ? textOfMsg(stopped.cause, '') : ''
  return t('changes.notLiveBecause', { when: whenText(stopped.at, timeZone.value, format), reason }).trim()
})
/** The planned time of a scheduled draft (an online entry's changes take a day instead, D130). */
const scheduledAt = computed(() => (state.value === 'live' ? undefined : props.entry?.publishAt))
/** "Veröffentlichen …": a draft, or unpublished changes (saved, or typed and saved on the way). */
const publishable = computed(() => isDraft.value || (keepsChanges.value && (!!pending.value || dirty.value)))
/**
 * The status badge: the same words as the entry's row (utils/rowView, D113), with its waiting requests (F3). A draft
 * shows its first badge (its plan, stop or publish request stands in for "Entwurf"); an online entry shows the first
 * thing that waits, except its end, which the form shows in its field.
 */
const entryStatus = computed(() => {
  const e = props.entry
  if (!e) return undefined
  return statusOf(props.brick, {
    data: e.data,
    state: state.value,
    ...(e.publishAt === undefined ? {} : { publishAt: e.publishAt }),
    ...(pending.value ? { unpublished: { since: pending.value.since } } : {}),
    ...(e.changes ? { changes: e.changes } : {}),
    ...(e.stopped ? { stopped: e.stopped } : {}),
    ...(e.requests ? { requests: e.requests } : {}),
  }, today.value, props.schema.week)
})
const status = computed(() => {
  const st = entryStatus.value
  if (!st) return undefined
  const { badges } = rowView(st, { approver: false, timeZone: timeZone.value, today: today.value, main: main.value, repeats: !!repeats.value }, { t, format })
  return st.now === 'draft' ? badges[0] : badges.find((b) => b.key !== 'now' && !b.key.startsWith('ends')) ?? badges[0]
})
const statusText = computed(() => status.value?.text ?? '')
/** A named exception makes a long state ("Betriebsurlaub Winter: von … bis …"): it wraps instead of widening the page. */
const LONG_STATE = 'max-w-full shrink justify-start rounded-xl whitespace-normal'
/**
 * "Auf der Website zeigen" (slice 6): where an online entry shows, its own page, else the page its brick names
 * (previewPageOf, the start page without one). From 768 px it opens the website view there with the entry selected (a
 * single by its brick key, as its mark names it); a phone opens the public page in a new tab.
 */
const onWebsite = computed(() => {
  const e = props.entry
  // After mount: the server knows no screen width, and a link it wrote for another width would keep its address.
  if (!mounted.value || !e || !props.site.release || entryStatus.value?.now !== 'online') return undefined
  const own = props.brick.kind === 'collection' ? pageOf(props.schema, props.brickKey, props.brick, e, locale.value, { released: true, today: today.value }) : undefined
  const path = own?.path ?? previewPageOf(props.schema, props.brickKey, locale.value)
  return wide.value
    ? { to: `/s/${props.site.slug}/website?path=${encodeURIComponent(path)}&locale=${locale.value}&entry=${props.brick.kind === 'single' ? props.brickKey : e._id}` }
    : { href: `${siteOrigin(props.site, platformHost)}${path}` }
})
const statusVariant = computed(() => status.value?.tone ?? 'soft')
/** The right column's status card: online, unpublished changes, draft or scheduled; a new entry starts as a draft. */
const statusCard = computed(() => !!statusText.value || offlineable.value)
const wideSide = useMediaQuery('(min-width: 1280px)')
/** The right column: from 1280px while the preview is closed (the preview takes that room when open), when it has something to show. */
const sideMode = computed(() => bar.value && wideSide.value && !showPreview.value && (statusCard.value || !!sideImage.value || sideSlug.value.length > 0 || sideGroups.value.length > 0))
const base = computed(() => `/s/${props.site.slug}/all`)
useCrumbs(() => [
  { label: t('nav.all'), to: base.value },
  ...(props.brick.kind === 'collection' ? [{ label: shown(props.brick.label), to: `${base.value}/${props.brickKey}` }, { label: title.value }] : [{ label: title.value }]),
])
// After a refused save, the first field with an error gets the focus (its message is read with it), in the middle of
// the window: on a phone the browser alone would leave it under the sticky save bar or the open publish panel.
watch(issues, (list) => {
  if (list.length) nextTick(() => {
    const control = formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')
    control?.scrollIntoView({ block: 'center' })
    control?.focus({ preventScroll: true })
  })
})

// A refusal that names no field stands above the form, out of sight from the sticky save bar.
const problemLine = ref<HTMLElement | null>(null)
watch(problem, (text) => { if (text) nextTick(() => { if (!issues.value.length) problemLine.value?.scrollIntoView({ block: 'nearest' }) }) })

// Field groups (display only). Phones always show headings; tabs need room.
// The start of a repeating collection is not shown: the title or the choice of a free period stands for it.
const grouped = computed(() => groupFields(repeats.value ? Object.fromEntries(Object.entries(fields.value).filter(([key]) => key !== repeats.value!.start)) : fields.value))
const visibleGroups = computed(() => grouped.value.groups.filter((g) => g.fields.some(([, f]) => isShown(f, draft.value))))
/**
 * What the right column shows besides the status: the address (slug), the first picture outside a group (the cover),
 * and a group for search engines and sharing. Display only: in one column they stay where the config puts them.
 */
const SIDE_GROUP = /^(seo|search|sharing|meta)$/i
const sideSlug = computed(() => grouped.value.ungrouped.filter(([, f]) => f.type === 'slug'))
const sideImage = computed(() => grouped.value.ungrouped.find(([, f]) => f.type === 'image'))
const sideGroups = computed(() => visibleGroups.value.filter((g) => SIDE_GROUP.test(g.id)))
const sideKeys = computed(() => new Set([...sideSlug.value, ...(sideImage.value ? [sideImage.value] : [])].map(([key]) => key)))
const mainUngrouped = computed(() => (sideMode.value ? grouped.value.ungrouped.filter(([key]) => !sideKeys.value.has(key)) : grouped.value.ungrouped))
const mainGroups = computed(() => (sideMode.value ? visibleGroups.value.filter((g) => !SIDE_GROUP.test(g.id)) : visibleGroups.value))
const wide = useMediaQuery('(min-width: 768px)', { ssrWidth: 1024 })
const tabbed = computed(() => props.brick.layout === 'tabs' && wide.value)
const activeTab = ref('')
watch(() => mainGroups.value, (list) => { if (!list.some((g) => g.id === activeTab.value)) activeTab.value = list[0]?.id ?? '' }, { immediate: true })
// A fact's panel ("In Praxis ändern") opens the entry at one field (`?field=price`): its tab shows and it gets the focus.
const wantedField = String(useRoute().query.field ?? '')
function focusField(field: string) {
  if (!Object.hasOwn(props.brick.fields, field)) return
  const group = mainGroups.value.find((g) => g.fields.some(([key]) => key === field))
  if (tabbed.value && group) activeTab.value = group.id
  nextTick(() => {
    const control = document.getElementById(`f-${field}`)
    control?.scrollIntoView({ block: 'center' })
    control?.focus({ preventScroll: true })
  })
}
onMounted(() => { if (wantedField) focusField(wantedField) })
// The first action of a list row (`?do=`, R6): the editor opens the publish panel, or puts the focus where the person
// acts: the notice of a change ("Tag ändern"), or what stopped. The notices load after the form, so the
// focus waits for them (up to five seconds).
const doRoute = useRoute()
const wantedDo = String(doRoute.query.do ?? '')
let doTimer: ReturnType<typeof setTimeout> | undefined
function focusWhenShown(selector: string, left = 50) {
  const target = document.querySelector<HTMLElement>(selector)
  if (target) {
    target.scrollIntoView({ block: 'center' })
    target.focus({ preventScroll: true })
  } else if (left > 0) doTimer = setTimeout(() => focusWhenShown(selector, left - 1), 100)
}
onBeforeUnmount(() => clearTimeout(doTimer))
/**
 * `?do=` does its one thing, then leaves the address (F8): a reload or Back does not do it again. "Tag ändern" aims at
 * the day button of the change the badge names, never at a change that holds today nor at "Änderung aufheben". When
 * nothing is left to do, nothing happens. A list has no end action (D144).
 */
function doneWithDo() {
  const { do: _done, ...query } = doRoute.query
  void useRouter().replace({ query })
}
onMounted(() => {
  if (!wantedDo) return
  const change = entryStatus.value?.waiting.find((w) => w.kind === 'change')
  if (wantedDo === 'publish' || (wantedDo === 'day' && scheduledAt.value)) {
    if (publishable.value) openPublish()
  } else if (wantedDo === 'day' && change?.kind === 'change') {
    const at = change.yearly ? `[data-yearly][data-from$="${change.from.slice(4)}"]` : `[data-from="${change.from}"]`
    focusWhenShown(`[data-test="dated-notices"] [data-notice]${at}:not([data-stopped]):not([data-holds]) [id^="dated-day-"][id$="-open"]`)
  } else if (wantedDo === 'fix') focusWhenShown('#entry-stopped, [data-test="dated-notices"] [data-notice][data-stopped] [id$="-open"]')
  doneWithDo()
})
const groupHasIssue = (g: FieldGroup) => g.fields.some(([key]) => issues.value.some((i) => i.path === key || i.path.startsWith(`${key}.`)))
// In another language, a tab whose fields miss a translation or hold an outdated one says so, like the language switch.
const gapRoots = computed(() => new Set([...(storedTranslation.value?.missing ?? []), ...(storedTranslation.value?.outdated ?? [])].map((leaf) => leaf.split('.')[0]!)))
const groupHasGap = (g: FieldGroup) => g.fields.some(([key]) => gapRoots.value.has(key))
// A refused save shows the first tab that holds an error.
watch(issues, () => { const first = mainGroups.value.find(groupHasIssue); if (tabbed.value && first) activeTab.value = first.id })
const setField = (key: string, value: Json | undefined) => form.setField(key, value)
const fieldProps = computed(() => ({ all: props.brick.fields, draft: draft.value, baseline: baseline.value, locale: locale.value, locales: props.schema.locales, issues: fieldIssues.value, route: props.brick.kind === 'collection' ? props.brick.route : undefined }))

// The entry limit spans all fields and languages, so no field counter shows it (SPEC 3). Counted as the server does
// (core entryBytes: the stored text, the draft over the stored data; the prints may lag by a few bytes), after the
// typing pause of the editors, not on every key. Save stays possible: a save that shrinks an entry over the limit passes.
const typed = refDebounced(draft, 300)
const size = computed(() => {
  const used = entryBytes({ ...props.entry?.data, ...typed.value }, props.entry?.prints ?? {})
  const limit = SITE_BUDGET.entryBytes
  const text = (bytes: number) => sizeText(bytes, format.number)
  if (used > limit) return { over: true, text: t('entry.size.over', { used: sizeText(used, format.number, 'up'), limit: text(limit), over: sizeText(used - limit, format.number, 'up') }) }
  if (used >= limit * 0.8) return { over: false, text: t('entry.size.near', { used: sizeText(used, format.number, 'down'), limit: text(limit) }) }
  return undefined
})

/** Long texts that lost most of their length since the last save (a slip, or a rewrite): a hint, never a block. */
const shrunk = computed(() => (dirty.value ? shrunkTexts(fields.value, baseline.value, typed.value, locale.value).map((s) => shrunkHint(s, shown(fields.value[s.key]!.label), { t, format })) : []))

/** Save is only aria-disabled (it keeps the focus): while saving, for an entry someone removed, or with nothing new. */
const saveBlocked = computed(() => busy.value || !!props.removed || (!dirty.value && !!props.entry))
const saveLabel = computed(() => (busy.value ? (offline.value ? t('entry.save.waiting') : t('entry.save.saving')) : isDraft.value ? t('entry.save.draft') : t('entry.save.save')))
async function save() {
  // The save button is only aria-disabled (below), so a keyboard press still lands here.
  if (busy.value || props.removed || (!dirty.value && props.entry)) return
  if (!weekChosen()) return
  if (await form.save()) {
    if (!waiting.value) savedOnce.value = true
    if (form.created.value) props.onCreated?.(form.created.value)
  }
}
/** Cmd/Ctrl+S anywhere in the form saves like the button (its guards included), never the browser's "Save page as". */
function onFormKey(event: KeyboardEvent) {
  if (!isModKey(event, 's')) return
  event.preventDefault()
  save()
}

// A conflict answer merges; the save repeats the last one's publish step.
async function keepMine() {
  if (form.keepMine() && await form.saveAgain() && !waiting.value) savedOnce.value = true
}
async function keepBoth() {
  if (form.mergeLists() && await form.saveAgain() && !waiting.value) savedOnce.value = true
}

const ops = useOps(computed(() => props.site.slug))
const removing = ref(false)
/** The person's own removal: the entry leaves the list before the mutation returns, and that is no news to them. */
const removingSelf = ref(false)
async function remove() {
  if (!props.entry) return
  removing.value = true
  removingSelf.value = true
  try {
    // A removal that went to approval leaves the entry where it is.
    if (await ops.removeEntry(props.entry._id, props.entry.lifeRev, props.tasks?.remove, title.value, props.entry.state === 'draft')) {
      // Removing it drops the input too, as closing would: nothing to ask on the way out.
      form.discard()
      props.onRemoved?.()
    } else {
      removingSelf.value = false
    }
  } finally {
    removing.value = false
    askRemove.value = false
  }
}
const askRemove = ref(false)
const moreButton = ref<{ $el: HTMLElement } | null>(null)
/** The remove question opens from a menu item that leaves with the menu: closing it hands the focus back to "Mehr". */
function focusMore(event: Event) {
  event.preventDefault()
  moreButton.value?.$el.focus()
}
/** Entries that point at this one (N5), looked up only while the remove question is open. */
const removeUses = useConvexQuery(api.entries.usedBy, () => (askRemove.value && props.entry ? { site: props.site.slug, entry: props.entry._id } : 'skip'))
/** The older removed entries this removal would delete for good (a full trash), looked up the same way. */
const removeOverflow = useConvexQuery(api.entries.trashOverflow, () => (askRemove.value && props.entry ? { site: props.site.slug, entry: props.entry._id } : 'skip'))

// Someone else removed the entry (N1): restore and save, save as a new entry, or discard.
const mayCreate = computed(() => props.brick.kind === 'collection' && (!props.tasks || !!props.tasks.create))
async function restoreRemoved(lifeRev: number) {
  const typed = dirty.value
  if (await form.restoreAndSave(lifeRev, props.tasks?.remove) && typed && !waiting.value) savedOnce.value = true
}
async function saveAsNew() {
  if (await form.saveAsNew(props.tasks?.create) && form.created.value) props.onCreated?.(form.created.value)
}
function discardRemoved() {
  form.discard()
  props.onRemoved?.()
}

// More: a draft copy of this entry (UI.md 10.6). Copying belongs to the create right.
const canDuplicate = computed(() => !!props.entry && props.brick.kind === 'collection' && (!props.tasks || !!props.tasks.create))
const duplicateEntry = useConvexMutation(api.entries.duplicate)
const duplicating = ref(false)
async function duplicate() {
  if (!props.entry) return
  duplicating.value = true
  try {
    const result = await duplicateEntry.mutate({ site: props.site.slug, opId: crypto.randomUUID(), task: props.tasks?.create, entry: props.entry._id })
    // A proposal: the copy waits for approval, nothing to open yet.
    if (isProposal(result)) return useToast().show(t('basics.duplicate.sent'))
    useToast().show(result.state === 'draft' ? t('basics.duplicate.done') : t('ops.created'))
    await navigateTo(`/s/${props.site.slug}/all/${props.brickKey}/${result.entry}`)
  } catch (error) {
    useToast().show(opErrorOf(error).message, { tone: 'err' })
  } finally {
    duplicating.value = false
  }
}
const whyOpen = ref(false)

// The command palette lists the last entries opened.
watch(() => props.entry?._id, () => {
  if (props.entry) rememberEntry(props.site.slug, { to: props.brick.kind === 'single' ? `/s/${props.site.slug}/all/${props.brickKey}` : `/s/${props.site.slug}/all/${props.brickKey}/${props.entry._id}`, label: titleOf(props.brick, props.entry.data, main.value), area: shownLabel(props.brick.label, main.value) })
}, { immediate: true })

/** The status card's line under the badge: what a draft or a scheduled entry means for the website. */
const statusNote = computed(() => {
  if (pending.value) return t('entry.side.changesNote')
  if (!props.entry) return ''
  if (state.value === 'live') return t('entry.side.liveNote')
  return props.entry.publishAt ? t('entry.side.scheduledNote') : t('entry.side.draftNote')
})
/** Publishing belongs to the brick's create and edit tasks (staff need one of them). */
const publishTask = computed(() => props.tasks?.save ?? props.tasks?.create)
/** That task needs a yes: the publish goes to review (owners and managers hold no tasks here). */
// The server's rule, not the one task the publish names: any held create or edit task under withYes (review R3).
const publishReviewed = computed(() => !!props.tasks && publishWaits(props.brickKey, props.tasks.held ?? [], props.tasks.withYes ?? []))

const publishing = ref(false)
const when = ref<'now' | 'later'>('now')
const at = ref('')
/** The instant `at` names (ScheduleField); undefined while it names none or two. */
const picked = ref<number>()
const publishError = ref('')
const publishBusy = ref(false)
/** The day an online entry's unpublished changes start on ("Ab einem späteren Tag", D131), and what is wrong with it. */
const day = ref('')
const dayError = ref('')
watch(day, () => { dayError.value = '' })
const HOUR = 60 * 60 * 1000

/**
 * The entry's date field (`publishedOn`) carries a day to come: the panel says under "Jetzt" that the date holds
 * nothing back (D196). Not for the changes of an online entry: it shows on the website already.
 */
const ahead = computed(() => (keepsChanges.value ? undefined : publishedOnAhead(props.brick, draft.value, today.value, main.value)))

function openPublish() {
  const now = Date.now()
  const scheduled = scheduledAt.value
  when.value = scheduled ? 'later' : 'now'
  // A suggestion for "Online ab": the time already planned, else 9:00 at the site on the day to come the entry's date
  // names, else tomorrow.
  at.value = scheduled ? msToZoned(scheduled, timeZone.value) : `${ahead.value?.day ?? msToZoned(now + 24 * HOUR, timeZone.value).slice(0, 10)}T09:00`
  picked.value = scheduled
  day.value = ''
  dayError.value = ''
  publishError.value = ''
  publishing.value = true
}

async function doPublish() {
  publishError.value = ''
  if (!weekChosen()) return
  let ms: number | undefined
  let from: string | undefined
  if (when.value === 'later' && keepsChanges.value) {
    // A day, not a time: the changes become a change of that day (D125).
    dayError.value = !day.value ? t('dated.dayRequired') : day.value <= todayIn(timeZone.value) ? messageOf({ key: 'errors.dayNotAhead' }) : ''
    if (dayError.value) return document.getElementById('publish-day')?.focus()
    from = day.value
  } else if (when.value === 'later') {
    const problem = scheduleProblem(at.value, timeZone.value, picked.value, Date.now())
    if (problem === 'entry.publish.timeMissing') document.getElementById('publish-at')?.focus()
    else if (problem) publishError.value = t(problem)
    if (problem) return
    ms = picked.value
  }
  publishBusy.value = true
  try {
    if (!props.entry) {
      // A new entry is created and published in one step.
      if (await form.save(undefined, ms === undefined ? {} : { at: ms })) {
        publishing.value = false
        if (!waiting.value) savedOnce.value = true
        if (form.created.value) props.onCreated?.(form.created.value)
      }
      return
    }
    if (dirty.value) {
      // Online now is one save that publishes, so a save that needs a yes asks for all of it. Waiting changes of fields
      // this language does not show are not in that save, and a later day needs the stored changes: both take two steps.
      const atOnce = keepsChanges.value && !from && (props.entry.pending?.fields ?? []).every((key) => key in fields.value)
      // Unsaved input goes into the draft first; saving does not change lifeRev.
      if (!(await form.save(undefined, atOnce ? true : undefined))) return
      // A save that became a request wrote nothing, so there is nothing to publish yet; the form says that it waits.
      if (atOnce || waiting.value) {
        publishing.value = false
        return
      }
    }
    if (keepsChanges.value) {
      // The rev the form last saved or read: a newer save of someone else refuses the publish.
      await ops.publishChanges(props.entry._id, props.entry.lifeRev, form.baseRev.value, { from, task: publishTask.value, main: main.value })
      publishing.value = false
      return
    }
    // A plan sends the rev the form last saved or read: content someone else saved since refuses it (D105).
    await ops.publishEntry(props.entry._id, props.entry.lifeRev, { at: ms, rev: ms === undefined ? undefined : form.baseRev.value, task: publishTask.value, timeZone: timeZone.value, main: main.value })
    publishing.value = false
  } catch (error) {
    const e = opErrorOf(error)
    // Refused for its fields: they show what is wrong, an empty required one as an error now, not a note (D116).
    form.showFieldErrors(e)
    publishError.value = e.message
  } finally {
    publishBusy.value = false
  }
}

const askUnpublish = ref(false)
async function doUnpublish() {
  if (!props.entry) return
  publishBusy.value = true
  publishError.value = ''
  try {
    await ops.unpublishEntry(props.entry._id, props.entry.lifeRev, { task: publishTask.value, timeZone: timeZone.value, wasLive: state.value === 'live', at: props.entry.publishAt, main: main.value })
    askUnpublish.value = false
    publishing.value = false
  } catch (error) {
    publishError.value = opErrorOf(error).message
  } finally {
    publishBusy.value = false
  }
}


const askDiscard = ref(false)
// "Veröffentlichen …" and "Offline nehmen" give way to their question, and the question to them: without this the focus
// falls to the top of the page each time. The question takes it; closed, it goes back to the button, or to the title
// when the button is gone too. Only a lost focus moves: a refused publish has put it on the field that is wrong.
const vTakeFocus = { mounted: (el: HTMLElement) => el.focus() }
const asked = computed(() => (publishing.value ? 'publish' : askUnpublish.value ? 'unpublish' : ''))
watch(asked, (now, before) => {
  if (!now) nextTick(() => {
    if (document.activeElement && document.activeElement !== document.body) return
    ;(document.querySelector<HTMLElement>(`[data-asks="${before}"]`) ?? document.getElementById('entry-title'))?.focus()
  })
})
const discardBusy = ref(false)
const discardError = ref('')
/** Verwerfen: unsaved input goes too, then the saved changes; the form shows the website's version again. */
async function doDiscard() {
  if (!props.entry) return
  discardBusy.value = true
  discardError.value = ''
  try {
    form.discard()
    await ops.discardChanges(props.entry._id, props.entry.rev, props.tasks?.save)
    askDiscard.value = false
    savedOnce.value = false
  } catch (error) {
    discardError.value = opErrorOf(error).message
  } finally {
    discardBusy.value = false
  }
}
/** After a save: "Gespeichert", or for unpublished changes that they are not online yet. */
const savedText = computed(() => (pending.value ? t('entry.savedNotLive') : t('entry.saved')))
const publishQuestionText = computed(() => {
  if (!keepsChanges.value) return publishQuestion(props.brick, draft.value, main.value, t)
  return t('entry.publish.changesWhen', { title: title.value })
})

// A new entry has no address yet: the preview gives it the one the server will make from its title (draftSlugs), so
// the site finds it on its own page. Read after the typing pause, so the page does not reload on every key.
const newSlugs = computed(() => (props.entry ? undefined : draftSlugs(props.brickKey, props.brick, props.schema.locales, typed.value)))
const previewData = computed(() => (newSlugs.value ? { ...draft.value, ...newSlugs.value } : draft.value))
/** The field with the focus (its frame carries path, type and label): the preview outlines where the page shows it. */
const focused = ref<{ path: string; type: string; label: string }>()
function onFocusIn(event: FocusEvent) {
  const frame = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-path]') : null
  if (frame?.dataset.path) focused.value = { path: frame.dataset.path, type: frame.dataset.type ?? '', label: frame.dataset.label ?? '' }
}
const previewFocus = computed(() => focused.value && { ...focused.value, text: focusText(focused.value.type, leafValue(previewData.value, focused.value.path), locale.value) })
/** The label of the field a new entry's address is made from, while it is empty: there is no page to show yet. */
const previewWaitsFor = computed(() => {
  if (props.entry || props.brick.kind !== 'collection' || !props.brick.route) return undefined
  const key = slugKeyOf(props.brick)
  const slug = key === undefined ? undefined : props.brick.fields[key]
  if (slug?.type !== 'slug' || textIn(typed.value[slug.from], main.value).trim()) return undefined
  return shown(props.brick.fields[slug.from]!.label)
})
/**
 * The entry's addresses per language as the preview shows it, the typed values over the stored ones (a task form
 * holds only some fields), so a translation typed just now gives it its page: `routed` from the route alone, `pages`
 * without the languages it is untranslated in (core urlsFor). Undefined for a brick without a route.
 */
const previewUrls = computed(() => {
  const brick = props.brick
  if (brick.kind !== 'collection' || !brick.route) return undefined
  const entry = { id: props.entry?._id ?? 'new', data: { ...props.entry?.data, ...typed.value, ...newSlugs.value } as never }
  return { routed: routeUrls(props.schema, brick, entry), pages: urlsFor(props.schema, props.brickKey, brick, entry) }
})
/**
 * Why the preview shows no page: the entry's time is over (the site shows it no more, its page would be "not found"),
 * a new entry's address cannot be made yet, or the entry has no page in this language until it is translated.
 */
const previewNotice = computed(() => {
  // The preview shows the entry as if it were online: it ended when `statusOf` of the typed values says so (D113).
  const data = { ...props.entry?.data, ...typed.value }
  const last = shownUntil(props.brick, data, props.schema.week)
  if (last && statusOf(props.brick, { data, state: 'live' }, todayIn(timeZone.value), props.schema.week).now === 'ended') return t('entry.preview.ended', { date: formatDay(last, format) })
  const urls = previewUrls.value
  if (!urls) return undefined
  if (previewWaitsFor.value) return t('entry.preview.needsTitle', { field: previewWaitsFor.value })
  if (!urls.routed[locale.value] || urls.pages[locale.value]) return undefined
  const language = languageName(locale.value, uiLocale.value)
  // How the site treats it there (core untranslatedMode): left out, or listed in the main language without a page.
  return untranslatedMode(props.brick as CollectionBrick) === 'hide'
    ? t('entry.preview.untranslated', { language })
    : t('entry.preview.untranslatedListed', { language, main: languageName(main.value, uiLocale.value) })
})
// Preview: the entry's own page when it has one in this language, else the page that shows its brick (previewPageOf).
const previewPath = computed(() => {
  if (previewNotice.value) return undefined
  return previewUrls.value?.pages[locale.value] ?? previewPageOf(props.schema, props.brickKey, locale.value)
})

// The preview builds the site from all its entries, so it reads them only while it is open.
const previewRead = useConvexQuery(api.entries.ofBricks, () => (showPreview.value ? { site: props.site.slug, bricks: Object.keys(props.schema.bricks) } : 'skip'))
const previewEntries = computed(() => previewRead.data.value)
// The preview needs the URLs and library descriptions of the referenced photos and PDFs (fields and texts), also of one uploaded just now.
const fileIds = computed(() => previewFileIds(draft.value, (previewEntries.value ?? []).map((e) => e.data)))
const { data: fileInfo } = useConvexQuery(api.uploads.urls, () => (showPreview.value && fileIds.value.length ? { site: props.site.slug, ids: fileIds.value } : 'skip'))
function files(id: string) {
  const f = fileInfo.value?.[id]
  return f ? { url: f.url, name: f.name, size: f.size, alt: f.alt, ...(f.width ? { width: f.width } : {}), ...(f.height ? { height: f.height } : {}), ...(f.focus ? { focus: f.focus } : {}) } : undefined
}

// The save bar sits at the bottom: while this editor is open, the layout hides the phone tab bar and the toast sits
// above the bar (its height changes with the publish panel and the notes in it).
const barEl = ref<HTMLElement>()
const { height: barHeight } = useElementSize(barEl, undefined, { box: 'border-box' })
const bottomBar = useBottomBar()
// Above 0 from mount to unmount, also before the browser first reports the bar's height, so the tab bar never flashes.
onMounted(() => { bottomBar.value ||= 1 })
watch(barHeight, (height) => { bottomBar.value = Math.max(1, Math.ceil(height)) })
onBeforeUnmount(() => { bottomBar.value = 0 })
</script>

<template>
  <div ref="editorEl" :class="['editor', split && 'is-split']" :style="split ? { '--form-width': `${formWidth}px` } : undefined" @keydown="onFormKey">
    <form
      :id="formId" ref="formEl" novalidate
      :class="['entry-form grid gap-x-10 gap-y-6', sideMode && 'has-side', split && 'px-8 pt-7 pb-12']"
      @submit.prevent="save" @focusin="onFocusIn"
    >
      <div class="main-col grid min-w-0 content-start gap-6">
        <header class="grid gap-2.5">
          <div class="flex items-center justify-between gap-3">
            <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <!-- tabindex: the focus lands here when the last notice of a planned change goes (DatedNotices). -->
              <h1 id="entry-title" class="text-2xl outline-none min-[900px]:text-[1.875rem]" tabindex="-1">{{ title }}</h1>
              <Badge v-if="bar && !sideMode && statusText" :variant="statusVariant" :class="LONG_STATE">{{ statusText }}</Badge>
            </div>
            <DropdownMenu v-if="entry && !removed">
              <DropdownMenuTrigger as-child>
                <Button ref="moreButton" type="button" variant="ghost" :size="bar ? 'icon-sm' : 'default'" :aria-label="bar ? t('entry.more') : undefined" class="-mr-2 shrink-0 text-muted-foreground"><EllipsisIcon aria-hidden="true" /><template v-if="!bar">{{ t('entry.more') }}</template></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem v-if="canDuplicate" class="min-h-9 pointer-coarse:min-h-11" :disabled="duplicating" @select="duplicate">{{ t('basics.duplicate.menu') }}</DropdownMenuItem>
                <DropdownMenuItem as-child class="min-h-9 pointer-coarse:min-h-11">
                  <NuxtLink :to="`/s/${site.slug}/changes?entry=${entry._id}`">{{ t('basics.history.ofEntry') }}</NuxtLink>
                </DropdownMenuItem>
                <DropdownMenuItem v-if="pending && !readOnly" class="min-h-9 pointer-coarse:min-h-11" @select="askDiscard = true">{{ t('entry.discard.menu') }}</DropdownMenuItem>
                <DropdownMenuItem v-if="canRemove && brick.kind === 'collection'" variant="destructive" class="min-h-9 pointer-coarse:min-h-11" @select="askRemove = true">{{ t('entry.removeEntry') }}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <!-- Phones and the one-column desktop form: the status under the title. The right column has its own card. -->
          <div v-if="statusText && !sideMode && !(bar && state === 'live')" class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge v-if="!bar" :variant="statusVariant" :class="[LONG_STATE, 'text-sm']">{{ statusText }}</Badge>
            <Popover v-if="entry && state !== 'live'" v-model:open="whyOpen">
              <PopoverTrigger as-child>
                <Button type="button" variant="link" class="h-9 px-0 pointer-coarse:h-11">{{ t('basics.why.link') }}</Button>
              </PopoverTrigger>
              <PopoverContent align="start" class="w-80 max-w-[calc(100vw-2rem)]">
                <WhyNotPublic
                  :site="site.slug" :entry="entry._id" :locale="locale" :time-zone="timeZone" :main="main"
                  @publish="whyOpen = false; openPublish()" @restore="whyOpen = false; ops.restoreEntry(entry._id, entry.lifeRev, tasks?.remove)" @translate="whyOpen = false; switchLanguage($event)"
                />
              </PopoverContent>
            </Popover>
          </div>
          <LanguageSwitch v-if="schema.locales.length > 1" :locales="schema.locales" :model-value="locale" :gap="gapIn" :blocked="dirty" @update:model-value="switchLanguage" />
          <p v-if="foreign" class="text-sm text-muted-foreground">{{ t('entry.foreignHint') }}</p>
          <p v-for="line in translationState" :key="line" class="text-sm text-muted-foreground" data-slot="translation-state">{{ line }}</p>
        </header>

        <!-- Verwerfen asks first: the unpublished changes cannot come back. -->
        <div v-if="askDiscard && pending" class="grid gap-2.5 rounded-lg border bg-sidebar p-3.5" role="group" aria-labelledby="discard-warning">
          <p id="discard-warning">{{ t('entry.discard.warning', { title }) }}</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" :disabled="discardBusy" @click="doDiscard">{{ t('entry.discard.button') }}</Button>
            <Button type="button" variant="outline" @click="askDiscard = false">{{ t('entry.cancel') }}</Button>
          </div>
          <p v-if="discardError" class="rounded-md bg-destructive/10 px-3 py-2.5 font-medium text-destructive" role="alert">{{ discardError }}</p>
        </div>

        <!-- Wide screens without the right column: publishing under the header (the top bar has no room for the panel). -->
        <template v-if="bar && !sideMode">
          <EntryPublishPanel
            v-if="publishing" v-take-focus v-model:when="when" v-model:at="at" v-model:picked="picked" v-model:day="day" :question="publishQuestionText"
            :time-zone="timeZone" :scheduled="!!scheduledAt" :busy="publishBusy || busy" :error="publishError" :by-day="keepsChanges" :day-error="dayError" :review="publishReviewed" :ahead="ahead"
            @publish="doPublish" @clear-schedule="doUnpublish" @cancel="publishing = false"
          />
          <div v-if="askUnpublish" v-take-focus tabindex="-1" role="group" aria-labelledby="unpublish-warning" class="grid gap-2.5 rounded-lg border bg-sidebar p-3.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/80">
            <p id="unpublish-warning">{{ t('entry.unpublish.warning', { title }) }}</p>
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="destructive" :disabled="publishBusy" @click="doUnpublish">{{ t('entry.unpublish.button') }}</Button>
              <Button type="button" variant="outline" @click="askUnpublish = false">{{ t('entry.cancel') }}</Button>
            </div>
            <p v-if="publishError" class="rounded-md bg-destructive/10 px-3 py-2.5 font-medium text-destructive" role="alert">{{ publishError }}</p>
          </div>
        </template>

        <EntryGoneBanner
          v-if="removed && entry && !removingSelf"
          :site="site.slug" :brick-key="brickKey" :entry="entry" :dirty="dirty" :busy="busy"
          :may-restore="canRemove" :may-create="mayCreate"
          @restore="restoreRemoved" @save-as-new="saveAsNew" @discard="discardRemoved"
        />
        <LocalDraftOffer v-if="localOffer" :saved-at="localOffer.savedAt" :planned-from="localOffer.from" :today="today" :busy="busy" @restore="form.restoreLocal()" @discard="form.dropLocal()" />
        <div v-if="stoppedLine && !removed" id="entry-stopped" tabindex="-1" role="status" class="grid gap-1 rounded-md bg-warning/10 px-3 py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/80">
          <p class="font-semibold text-warning">{{ t('site.status.notPublished') }}</p>
          <p class="text-sm text-warning [overflow-wrap:anywhere]">{{ stoppedLine }}</p>
        </div>
        <DatedNotices v-if="entry && !removed" :site="site.slug" :entry="entry._id" :brick="brick" :main="main" :time-zone="timeZone" :currency="schema.currency" :task="tasks?.save" last-focus="entry-title" />
        <ConflictPanel
          v-if="conflict"
          :conflict="conflict" :draft="draft" :baseline="baseline" :fields="brick.fields" :locale="locale" :main="main"
          :can-keep-both="!!form.listMerge.value"
          @keep-mine="keepMine" @take-theirs="form.takeTheirs()" @keep-both="keepBoth"
        />
        <p v-if="problem" ref="problemLine" class="scroll-my-20 rounded-md bg-destructive/10 px-3 py-2.5 font-medium text-destructive" role="alert">{{ problem }}</p>
        <p v-if="readOnly" class="rounded-md bg-muted px-3 py-2.5 text-muted-foreground" role="status">{{ readOnlyNote }}</p>

        <NavPlace v-if="navTree" :slug="site.slug" :brick-key="brickKey" :entry="entry?._id" :place="place" :language="locale" :new-draft="brick.kind === 'collection'" />
        <div v-if="repeats && weekless && (free || startIssue)" class="grid gap-2" data-test="period-pick">
          <p id="period-pick-title" class="font-medium">{{ t('period.pick') }}</p>
          <p v-if="!free?.length" class="rounded-md bg-muted px-3 py-2.5" role="status">{{ t('period.noneFree') }}</p>
          <RadioGroup v-else :model-value="String(draft[repeats.start] ?? '')" class="flex flex-wrap gap-2" aria-labelledby="period-pick-title" :aria-invalid="startIssue ? true : undefined" :aria-describedby="startIssue ? 'period-pick-error' : undefined" @update:model-value="(start) => setField(repeats!.start, String(start))">
            <Label v-for="p in free" :key="p.start" :for="`period-${p.start}`" :class="RADIO_CARD"><RadioGroupItem :id="`period-${p.start}`" :value="p.start" />{{ pickText(p) }}</Label>
          </RadioGroup>
          <p v-if="startIssue" id="period-pick-error" class="text-sm font-medium text-destructive" role="alert">{{ messageOf(startIssue) }}</p>
        </div>
        <EntryFields v-bind="fieldProps" :entries="mainUngrouped" @update="setField" />
        <template v-if="tabbed">
          <Tabs v-if="mainGroups.length" v-model="activeTab">
            <TabsList>
              <TabsTrigger v-for="g in mainGroups" :key="g.id" :value="g.id">
                {{ shown(g.label) }}
                <span v-if="groupHasIssue(g)" class="size-2 rounded-full bg-destructive" role="img" :aria-label="t('entry.groupHasIssues')" />
                <span v-if="groupHasGap(g)" class="size-2 rounded-full bg-warning" role="img" :aria-label="t('entry.groupHasGaps')" />
              </TabsTrigger>
            </TabsList>
            <TabsContent v-for="g in mainGroups" :key="g.id" :value="g.id" force-mount class="grid gap-4 pt-4 data-[state=inactive]:hidden">
              <EntryFields v-bind="fieldProps" :entries="g.fields" @update="setField" />
            </TabsContent>
          </Tabs>
        </template>
        <template v-else>
          <section v-for="g in mainGroups" :key="g.id" class="grid gap-4 border-t pt-6">
            <h2 class="text-base font-semibold">{{ shown(g.label) }}</h2>
            <EntryFields v-bind="fieldProps" :entries="g.fields" @update="setField" />
          </section>
        </template>

        <!-- Phones: the save bar. z-20: above the text toolbar (z-5) and a card's settings button (z-10) that scroll
             under it; below popovers and the docked phone bar. Wide screens: Save is in the top bar, so this bar only
             holds the notes about the entry's size and shortened texts, and shows only while it has one. -->
        <div
          ref="barEl"
          :class="['bar sticky bottom-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-t bg-background py-3', bar && !(size || shrunk.length || offline) && 'sr-only']"
        >
          <!-- The live region must be in the accessibility tree before its text appears, so empty means sr-only (no space), not hidden. -->
          <p :class="['basis-full text-sm empty:sr-only', size?.over ? 'font-medium text-destructive' : 'text-muted-foreground']" aria-live="polite">{{ size?.text }}</p>
          <p v-if="shrunk.length" id="entry-shrunk" class="basis-full text-sm text-muted-foreground">{{ shrunk.join(' ') }}</p>
          <p v-if="offline" class="basis-full text-sm font-medium text-warning" role="status">{{ t('entry.save.offlineKept') }}</p>
          <template v-if="!bar">
            <!-- aria-disabled, not disabled: a disabled button cannot keep the focus, so a keyboard save would drop it to the page top. -->
            <Button v-if="!readOnly" type="submit" aria-keyshortcuts="Meta+S Control+S" :aria-describedby="shrunk.length ? 'entry-shrunk' : undefined" :aria-disabled="saveBlocked ? 'true' : undefined">{{ saveLabel }}</Button>
            <Button v-if="publishable && !publishing && !removed" type="button" variant="ghost" :disabled="busy" data-asks="publish" @click="openPublish">{{ scheduledAt ? t('entry.publish.changeSchedule') : t('entry.publish.open') }}</Button>
            <template v-if="!readOnly">
              <span v-if="!dirty && waiting" class="font-medium text-warning">{{ t('changes.waitsForYes') }}</span>
              <span v-else-if="!dirty && savedOnce" class="font-medium text-success">{{ savedText }}</span>
              <!-- While a save runs the button says what happens; text typed meanwhile is "Nicht gespeichert" once it ends. -->
              <span v-else-if="dirty && !busy" class="font-medium text-warning">{{ t('entry.unsaved') }}</span>
            </template>
            <Button type="button" variant="ghost" class="ml-auto" :aria-pressed="showPreview" @click="togglePreview">{{ showPreview ? t('entry.preview.close') : t('entry.preview.label') }}</Button>
            <Button v-if="onWebsite?.to" as-child variant="ghost"><NuxtLink :to="onWebsite.to">{{ t('website.show') }}</NuxtLink></Button>
            <Button v-else-if="onWebsite" as-child variant="ghost">
              <a :href="onWebsite.href" target="_blank" rel="noopener">{{ t('website.show') }}<span class="sr-only"> {{ t('nav.newTab') }}</span></a>
            </Button>
            <template v-if="offlineable && entry && state === 'live' && !removed">
              <Button v-if="!askUnpublish" type="button" variant="ghost" data-asks="unpublish" @click="askUnpublish = true">{{ t('entry.unpublish.button') }}</Button>
              <span v-else v-take-focus tabindex="-1" role="group" aria-labelledby="unpublish-warning" class="flex basis-full flex-wrap items-center gap-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/80">
                <span id="unpublish-warning">{{ t('entry.unpublish.warning', { title }) }}</span>
                <Button type="button" variant="destructive" :disabled="publishBusy" @click="doUnpublish">{{ t('entry.unpublish.button') }}</Button>
                <Button type="button" variant="outline" @click="askUnpublish = false">{{ t('entry.cancel') }}</Button>
              </span>
              <p v-if="publishError && askUnpublish" class="rounded-md bg-destructive/10 px-3 py-2.5 font-medium text-destructive" role="alert">{{ publishError }}</p>
            </template>
            <EntryPublishPanel
              v-if="publishing" v-take-focus v-model:when="when" v-model:at="at" v-model:picked="picked" v-model:day="day" :question="publishQuestionText"
              :time-zone="timeZone" :scheduled="!!scheduledAt" :busy="publishBusy || busy" :error="publishError" :by-day="keepsChanges" :day-error="dayError" :review="publishReviewed" :ahead="ahead"
              @publish="doPublish" @clear-schedule="doUnpublish" @cancel="publishing = false"
            />
          </template>
        </div>
      </div>

      <!-- The right column (from 1280px, preview closed): status and publishing, then the entry's address, picture and
           search fields. Inside the form, so Enter and the shortcuts work there too. -->
      <aside v-if="sideMode" class="side-col grid content-start gap-4" :aria-label="t('entry.side.label')">
        <section v-if="statusCard" class="grid gap-3 rounded-[14px] border bg-card p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">{{ t('entry.side.status') }}</h2>
            <Badge v-if="statusText" :variant="statusVariant" :class="LONG_STATE">{{ statusText }}</Badge>
          </div>
          <p v-if="statusNote" class="text-[13px] text-muted-foreground">{{ statusNote }}</p>
          <Popover v-if="entry && state !== 'live'" v-model:open="whyOpen">
            <PopoverTrigger as-child>
              <Button type="button" variant="link" class="h-auto justify-self-start px-0 text-[13px]">{{ t('basics.why.link') }}</Button>
            </PopoverTrigger>
            <PopoverContent align="start" class="w-80 max-w-[calc(100vw-2rem)]">
              <WhyNotPublic
                :site="site.slug" :entry="entry._id" :locale="locale" :time-zone="timeZone" :main="main"
                @publish="whyOpen = false; openPublish()" @restore="whyOpen = false; ops.restoreEntry(entry._id, entry.lifeRev, tasks?.remove)" @translate="whyOpen = false; switchLanguage($event)"
              />
            </PopoverContent>
          </Popover>
          <EntryPublishPanel
            v-if="publishing" v-take-focus v-model:when="when" v-model:at="at" v-model:picked="picked" v-model:day="day" :question="publishQuestionText"
            :time-zone="timeZone" :scheduled="!!scheduledAt" :busy="publishBusy || busy" :error="publishError" :by-day="keepsChanges" :day-error="dayError" :review="publishReviewed" :ahead="ahead"
            @publish="doPublish" @clear-schedule="doUnpublish" @cancel="publishing = false"
          />
          <div v-else-if="!removed" class="flex flex-wrap gap-2">
            <Button v-if="publishable" type="button" variant="outline" size="sm" :disabled="busy" data-asks="publish" @click="openPublish">{{ scheduledAt ? t('entry.publish.changeSchedule') : t('entry.publish.open') }}</Button>
            <Button v-if="offlineable && entry && state === 'live' && !askUnpublish" type="button" variant="ghost" size="sm" class="text-muted-foreground" data-asks="unpublish" @click="askUnpublish = true">{{ t('entry.unpublish.button') }}</Button>
          </div>
          <div v-if="askUnpublish" v-take-focus tabindex="-1" role="group" aria-labelledby="unpublish-warning" class="grid gap-2.5 border-t pt-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/80">
            <p id="unpublish-warning" class="text-sm">{{ t('entry.unpublish.warning', { title }) }}</p>
            <div class="flex flex-wrap gap-2">
              <Button type="button" variant="destructive" size="sm" :disabled="publishBusy" @click="doUnpublish">{{ t('entry.unpublish.button') }}</Button>
              <Button type="button" variant="outline" size="sm" @click="askUnpublish = false">{{ t('entry.cancel') }}</Button>
            </div>
            <p v-if="publishError" class="rounded-md bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive" role="alert">{{ publishError }}</p>
          </div>
        </section>
        <section v-if="sideImage || sideSlug.length" class="grid gap-5 rounded-[14px] border bg-card p-4">
          <EntryFields v-if="sideImage" v-bind="fieldProps" :entries="[sideImage]" @update="setField" />
          <EntryFields v-if="sideSlug.length" v-bind="fieldProps" :entries="sideSlug" @update="setField" />
        </section>
        <section v-for="g in sideGroups" :key="g.id" class="grid gap-4 rounded-[14px] border bg-card p-4">
          <h2 class="text-sm font-semibold">{{ shown(g.label) }}</h2>
          <EntryFields v-bind="fieldProps" :entries="g.fields" @update="setField" />
        </section>
      </aside>
    </form>

    <!-- Wide screens: the save state, Preview and Save in the panel's top bar. Save submits the form by its id. -->
    <Teleport v-if="bar" to="#studio-actions">
      <span v-if="!readOnly" class="min-w-0 truncate text-sm font-medium" aria-live="polite">
        <span v-if="!dirty && waiting" class="text-warning">{{ t('changes.waitsForYes') }}</span>
        <span v-else-if="!dirty && savedOnce" class="text-success">{{ savedText }}</span>
        <span v-else-if="dirty && !busy" class="inline-flex items-center gap-1.5 text-warning"><span class="size-1.5 rounded-full bg-warning" aria-hidden="true" />{{ t('entry.unsaved') }}</span>
      </span>
      <Button type="button" variant="ghost" class="h-9 gap-2 px-3" :aria-pressed="showPreview" @click="togglePreview">
        <component :is="showPreview ? EyeOffIcon : EyeIcon" aria-hidden="true" />{{ showPreview ? t('entry.preview.close') : t('entry.preview.label') }}
      </Button>
      <Button v-if="onWebsite?.to" as-child variant="ghost" class="h-9 px-3"><NuxtLink :to="onWebsite.to">{{ t('website.show') }}</NuxtLink></Button>
      <Button v-if="publishable && !publishing && !removed && !sideMode" type="button" variant="outline" class="h-9" :disabled="busy" data-asks="publish" @click="openPublish">{{ scheduledAt ? t('entry.publish.changeSchedule') : t('entry.publish.open') }}</Button>
      <Button v-if="offlineable && entry && state === 'live' && !removed && !sideMode && !askUnpublish" type="button" variant="ghost" class="h-9 text-muted-foreground" data-asks="unpublish" @click="askUnpublish = true">{{ t('entry.unpublish.button') }}</Button>
      <Button v-if="!readOnly" type="submit" :form="formId" class="h-9" aria-keyshortcuts="Meta+S Control+S" :aria-describedby="shrunk.length ? 'entry-shrunk' : undefined" :aria-disabled="saveBlocked ? 'true' : undefined">{{ saveLabel }}</Button>
    </Teleport>

    <!-- The destructive action sits in "Mehr", away from Speichern and Vorschau; the question stays. -->
    <EntryRemoveDialog v-model:open="askRemove" :slug="site.slug" :title="title" :uses="removeUses.error.value ? [] : removeUses.data.value" :overflow="removeOverflow.error.value ? [] : removeOverflow.data.value" :busy="removing" :draft="entry?.state === 'draft'" @confirm="remove" @close-auto-focus="focusMore" />

    <SplitHandle v-if="split" class="split-col" :value="formWidth" :min="FORM_MIN" :max="formMax" :label="t('entry.preview.resize')" @change="resizeForm" @reset="resetForm" />
    <PreviewPane
      v-if="showPreview"
      class="preview-col"
      :site="site"
      :schema="schema"
      :entries="previewEntries"
      :editing="{ brick: brickKey, entry: entry?._id, data: previewData, fields: Object.keys(fields) }"
      :locale="locale"
      :path="previewPath"
      :notice="previewNotice"
      :files="files"
      :revision="fileIds.join(',') + ':' + (fileInfo ? Object.values(fileInfo).filter(Boolean).length : 0)"
      :docked="split"
      :focus="previewFocus"
      @close="togglePreview"
    />
  </div>
</template>

<style scoped>
/* One column: the form keeps a readable width, on the left edge like every page frame (StudioPage). With the right
   column: form and an 18rem column. */
.entry-form { max-width: 45rem; }
.entry-form.has-side { max-width: 72rem; grid-template-columns: minmax(0, 1fr) 18rem; align-items: start; }
.editor > .preview-col { margin-top: 1.5rem; height: 80dvh; }
/* Wide screens with the preview open: form and preview share the panel, the preview flush with its edges. */
@media (min-width: 900px) {
  .editor.is-split { display: grid; grid-template-columns: var(--form-width) auto minmax(0, 1fr); align-items: start; }
  .editor.is-split .entry-form { max-width: none; }
  .editor.is-split > :is(.preview-col, .split-col) {
    margin-top: 0; position: sticky; top: var(--studio-header-height);
    height: calc(100dvh - var(--studio-header-height) - 0.75rem);
  }
}
/* The save bar keeps clear of the home indicator. */
.bar { padding-bottom: calc(12px + env(safe-area-inset-bottom)); }
</style>
