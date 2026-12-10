<!-- The task form (UI.md 3.1, 3.2): only the task's fields, prefilled by the server, saved with one
     opId per attempt. Conflicts keep the person's input and show the new state next to it. On a site
     with more languages, a switch shows the texts to translate; one Speichern stores every language. The person's own
     proposal on the entry (SPEC 17) is where an edit starts while it waits; a rejected one can be reopened. A create task
     ends in a publish step (TEMPLATES 7.3): Veröffentlichen, Als Entwurf speichern, Später veröffentlichen. An edit of a
     live entry offers Veröffentlichen (only its fields go online) and Speichern (they wait unpublished, SPEC 15). A task
     with `when: { from: 'ask' }` adds "Gilt ab" under its fields: a day makes the save a dated change (D125, D131).
     With `until: 'ask'` it adds "Gilt bis" too, and every save is an exception for those days; a task with
     `when: { from: '@today', until: '@today' }` shows no field, only its fixed values and one button for today. -->
<script setup lang="ts">
import { api } from '#convex/api'
import type { Brick, Json, Label as LabelText, Locale } from '@lupinum/ginko'
import { defaultsFor, isShown, leavesOf, stableJson, type Schema } from '@lupinum/ginko/internal'
import { textIn, TRANSLATION, useToday } from '@lupinum/ginko-editor'
import GinkoField from './fields/GinkoField.vue'
import LanguageSwitch from './LanguageSwitch.vue'
import EntryGoneBanner from './EntryGoneBanner.vue'
import LocalDraftOffer from './LocalDraftOffer.vue'
import ConflictPanel from './ConflictPanel.vue'
import ScheduleField from './ScheduleField.vue'
import StartsOnField from './StartsOnField.vue'
import ProposalWithdraw from './ProposalWithdraw.vue'
import { provideSiteIcons } from '../composables/useSiteIcons'
import { provideSiteRefs } from '../composables/useSiteRefs'
import { useFactUses } from '../composables/useFacts'
import FactUses from './FactUses.vue'
import { Button } from '@studio/components/ui/button'
import { XIcon } from '@lucide/vue'
import { ConfigProvider, injectConfigProviderContext } from 'reka-ui'
import { PROBLEM, SHEET_DIALOG } from '../utils/sheetDialog'
import type { Entry } from '../composables/useSiteData'
import { hasTranslation, hidesUntranslated, languageName, leafTranslation, leafValue, publishedOnAhead, taskFields, taskRef, taskTouches, titleOf, type Data, type Task } from '../utils/content'
import { shownLabel } from '../utils/labels'
import { opErrorOf } from '../composables/useOps'
import { useTaskDays, type Step } from '../composables/useTaskDays'
import { useTaskPeriod } from '../composables/useTaskPeriod'
import { earliestStart, latestYearlyUntil } from '../utils/datedDays'
import { isModKey } from '../utils/keys'
import { shrunkHint, shrunkTexts } from '../utils/shrunk'
import { refDebounced } from '@vueuse/core'
import { msToZoned, scheduleProblem, whenFull, whenWeekday } from '../utils/when'
import { whoText } from '../utils/who'
import { repeatsOf } from '../utils/periods'
import { coveredId } from '../utils/datedLines'
import FieldFrame from './fields/FieldFrame.vue'
import { Input } from '@studio/components/ui/input'
import { Switch } from '@studio/components/ui/switch'

const props = defineProps<{
  site: string
  brickKey: string
  brick: Brick
  task: Task
  /** The entry an `edit` task changes (singles: their one entry; pick tasks: the chosen one). */
  entry?: Entry
  main: Locale
  locales: readonly Locale[]
  /** The brick's remove task, so the person can undo a creation (staff need the grant). */
  removeTask?: Task
  /** Someone removed `entry` while the sheet was open (useKeptEntry): the input stays, the banner offers a way out. */
  removed?: boolean
  /** The person may restore a removed entry (owners, admins, staff with the remove task). */
  mayRestore?: boolean
  /** The titles of the brick's current entries, to point out a new one that already exists. */
  existing?: string[]
  /** The site's schema, so ref fields can list the entries they point to. */
  schema: Schema
  /** Opened to fix this rejected own proposal ("Korrigieren"): the form starts from its values. */
  reopen?: string
  /** The person is staff and the task needs approval (SPEC 17): what goes live waits for a yes, so the primary button sends it for review. */
  approval?: boolean
  /** A period task (`repeats`): the period it works on, as the page read it when the sheet opened. */
  period?: { start: string; end: string }
  /**
   * A period without an entry and `copyLast`: the newest earlier entry, whole, whose values the form starts with; null
   * for none. Copied values are where the form starts, not input (closing asks nothing, no local copy, nothing saved).
   */
  copyFrom?: Entry | null
}>()
const emit = defineEmits<{ close: []; entry: [id: string] }>()
const { t, format, locale: uiLocale } = useI18n()
const shown = (label: LabelText) => shownLabel(label, props.main)

provideSiteRefs(() => props.site, () => props.schema, () => props.main)
provideSiteIcons(() => props.site)
// A fact field ("Preis ändern") says which texts quote it, so the change is made knowing where it shows.
const factUses = useFactUses(() => props.site, () => props.schema, () => props.brickKey)
const factQuotes = (key: string) => factUses.quotes()?.[key]
const fields = computed(() => taskFields(props.brick, props.task))
/** The fields the task's dated notices are about: those it shows and those it sets. */
const touched = computed(() => taskTouches(props.brick, props.task))
const isCreate = computed(() => props.task.kind === 'create')
const ref_ = computed(() => taskRef(props.brickKey, props.task))
/** A period task's sheet (`repeats`, rule 3): one press saves this period's entry, whichever it finds or makes. */
const isPeriod = computed(() => props.task.kind === 'period' && !!props.period)
/** The period task is for the running period ("diese Woche"), not the next one. */
const thisPeriod = computed(() => props.task.kind === 'period' && props.task.period === 'current')
/** The period the sheet works on: the one it opened with, until the person takes the input over to the new one. */
const sheetPeriod = ref(props.period ? { start: props.period.start, end: props.period.end } : undefined)

// "Gilt ab" (below): declared before the form, whose local copy keeps the day with the input.
const startsOn = ref('')
/** The day field holds a date typed by keyboard and not finished (StartsOnField): no save until it is a day or empty. */
const startsOnBad = ref(false)
/** "Gilt bis" of a task that asks both days, with its own "not finished" state. */
const untilOn = ref('')
const untilBad = ref(false)
/** "Jedes Jahr wiederholen" and "Name" of a task that asks for them, kept in the local copy with the days. */
const yearly = ref(false)
const changeName = ref('')
/** The name in each other language of the site, by language (the lines under "Name"). */
const otherNames = ref<Record<string, string>>({})
const form = useEntryForm({
  site: computed(() => props.site),
  brickKey: () => props.brickKey,
  brick: () => props.brick,
  fields: () => fields.value,
  // A create task makes a new entry even when one is passed.
  entry: () => (isCreate.value ? undefined : props.entry),
  main: () => props.main,
  timeZone: () => props.schema.timeZone,
  // Every language in one save (the switch below); local copies stay with the main language and hold whole values.
  locale: () => props.main,
  allLanguages: true,
  task: () => ref_.value,
  removeTask: () => (props.removeTask ? taskRef(props.brickKey, props.removeTask) : undefined),
  draft: () => !isCreate.value && props.entry?.state === 'draft',
  // A period sheet learns of a removal at the press (`seen` no longer fits) and offers "Neu eintragen" instead.
  removed: () => !isCreate.value && !!props.removed && !isPeriod.value,
  day: startsOn,
  until: untilOn,
  yearly,
  name: changeName,
  names: otherNames,
  period: () => (isPeriod.value ? { task: ref_.value, ...sheetPeriod.value! } : undefined),
})
const { draft, baseline, initial, ready, issues, problem, conflict, busy, offline, waiting, dirty, localOffer } = form
/** The form holds the values of an own proposal, not the stored ones. */
const fromProposal = ref(false)

// Prefill (SPEC 2.7): stored values of the task's fields, then the task's preset, resolved on the server. It seeds
// the form once, so it is asked for only until the form has loaded: a later run (every save on the site starts one)
// can no longer fail into the open form. Later server changes reach the form through `entry` (useEntryForm).
const retrying = ref(false)
const prefillArgs = computed(() => (ready.value || retrying.value || isPeriod.value ? 'skip' : { site: props.site, task: ref_.value, ...(props.entry && !isCreate.value ? { entry: props.entry._id } : {}) }))
const { data: prefill, error: prefillError } = useConvexQuery(api.tasks.prefill, prefillArgs, { server: false })

// The person's own proposal on the entry through this task (proposals.ownFor): an open one is where the form starts,
// so sending again replaces it with what they see; a rejected one can be reopened to fix it.
// A period sheet asks by its period (state E): the request may be for a period that has no entry yet.
const ownArgs = () => {
  if (isPeriod.value) return props.approval ? { site: props.site, task: ref_.value, period: sheetPeriod.value!.start } : 'skip' as const
  return props.entry && !isCreate.value ? { site: props.site, entry: props.entry._id } : 'skip' as const
}
const { data: own, error: ownError } = useConvexQuery(api.proposals.ownFor, ownArgs, { server: false })
const mine = computed(() => (own.value && own.value.task === ref_.value ? own.value : null))
/** The proposal's values of this task's fields. */
const proposedValues = (o: NonNullable<typeof mine.value>): Data =>
  Object.fromEntries(Object.entries(o.fields as Data).filter(([k]) => Object.hasOwn(fields.value, k)))
let beforeRequest = { startsOn: '', untilOn: '', yearly: false, changeName: '', otherNames: {} as Record<string, string> }
/** Starts the form from an own proposal's values over `start`. */
function loadProposal(start: Data, o: NonNullable<typeof mine.value>) {
  // What the day fields held before the request, for when it goes away (a reopen starts from a clean form too).
  if (!fromProposal.value) beforeRequest = { startsOn: startsOn.value, untilOn: untilOn.value, yearly: yearly.value, changeName: changeName.value, otherNames: { ...otherNames.value } }
  // A dated request keeps its day: sending it again replaces it with a request for that day, not for now. Set
  // before the load, so the form counts them as where it started, not as input.
  if (o.from) startsOn.value = o.from
  if (o.until) untilOn.value = o.until
  if (o.yearly) yearly.value = true
  if (o.name) changeName.value = o.name
  if (o.names) otherNames.value = Object.fromEntries(Object.entries(o.names).filter(([locale]) => locale !== props.main))
  form.load({ ...start, ...proposedValues(o) }, start)
  fromProposal.value = true
}

// The values the form started from (the prefill, plus the schema defaults of a new entry). The prefill query is skipped
// once the form has loaded, so reopenOwn and the `mine` watch below cannot read `prefill`. The seed is frozen, so they
// read `startValues()`: the live stored values under the seed's preset.
const seed = shallowRef<Data>()
/** The fields whose seed differs from what the entry stored at load: the task's preset (or schema default) set them. */
const presetKeys = new Set<string>()
/** What an untouched form shows now: the live entry's values, except the fields the task presets, which keep the preset. */
function startValues(): Data {
  const start = { ...seed.value }
  if (isCreate.value || !props.entry) return start
  for (const k of Object.keys(fields.value)) {
    if (presetKeys.has(k)) continue
    const stored = props.entry.data[k]
    if (stored === undefined) delete start[k]
    else start[k] = stored
  }
  return start
}
watch([prefill, own, ownError], ([p]) => {
  // Both answers first, so the form does not start on the stored values and jump; a failed proposal read does not hold it up.
  // A period sheet has its own start (below).
  if (!p || ready.value || isPeriod.value || (ownArgs() !== 'skip' && own.value === undefined && !ownError.value)) return
  // A new entry starts from the schema defaults; choices without a default stay unset on purpose (UI.md 5).
  const start: Data = isCreate.value ? { ...defaultsFor(fields.value, props.schema.week) } : {}
  const o = mine.value
  seed.value = { ...start, ...(p as Data) }
  presetKeys.clear()
  if (props.entry && !isCreate.value) for (const k of Object.keys(fields.value)) if (stableJson(seed.value[k] ?? null) !== stableJson(props.entry.data[k] ?? null)) presetKeys.add(k)
  // An open proposal that no longer fits (someone changed its fields since) is not where the form starts: its banner says so.
  if (o && ((o.status === 'open' && o.fits) || o.proposal === props.reopen)) loadProposal(seed.value, o)
  else form.load(seed.value)
}, { immediate: true })
const today = useToday(computed(() => props.schema.timeZone))
// The period of a period task's sheet (useTaskPeriod); the start below sets `copied` and `wasOnline`.
const { copied, wasOnline, periodLine, copiedLine, wentOffline, showsDraftLine, goneLine, takenLine, turned, turnedLine, takeOverPeriod, enterAgain } = useTaskPeriod({
  props, isPeriod, thisPeriod, sheetPeriod, form, today, t, uiLocale, dialog: () => dialog.value,
})
// A period sheet starts from its entry's values, else (`copyLast`) from the newest earlier entry, else from the defaults.
// The page opens it once the entry is read; the copied entry may still load.
watch([() => props.copyFrom, own, ownError], ([from]) => {
  if (!isPeriod.value || ready.value || (ownArgs() !== 'skip' && own.value === undefined && !ownError.value)) return
  let start: Data
  wasOnline.value = !!props.entry && props.entry.state !== 'draft'
  if (props.entry) start = Object.fromEntries(Object.keys(fields.value).filter((k) => props.entry!.data[k] !== undefined).map((k) => [k, props.entry!.data[k]!]))
  else {
    const source = repeatsOf(props.brick)?.copyLast ? from : null
    if (source === undefined) return
    start = { ...defaultsFor(fields.value, props.schema.week) }
    for (const [k, field] of Object.entries(fields.value)) if (source && source.data[k] !== undefined && field.type !== 'slug') start[k] = source.data[k]!
    copied.value = !!source
  }
  seed.value = start
  // State E: the person's own waiting request is where the form starts, so a second press replaces it with what they see.
  const o = mine.value
  if (o?.status === 'open' && o.fits) {
    copied.value = false
    loadProposal(start, o)
  } else form.load(start)
}, { immediate: true })
// The sheet now saves over that entry: the page reads it live, so the form follows later changes of it.
watch(() => conflict.value?.entry ?? form.periodTaken.value?.entry, (id) => { if (id) emit('entry', id) })
/** A refusal the server names keeps its own text; anything else (the connection) says it did not load. */
const prefillProblem = computed(() => (prefillError.value ? opErrorOf(prefillError.value, t('basics.notLoaded')).message : ''))
/**
 * "Erneut versuchen": Convex keeps one subscription per query and arguments, and only this sheet asks for this
 * prefill, so dropping it for a tick and asking again makes the server run it again (better-convex has no retry on
 * purpose). Not a reload: the page behind the sheet may hold input of its own.
 */
async function retry() {
  retrying.value = true
  await nextTick()
  retrying.value = false
}

// Languages (UI.md 3.1): the sheet opens in the main language with every field of the task. Another language shows the
// texts to translate; German input made there still counts and is saved with the rest.
const lang = ref<Locale>(props.main)
const foreign = computed(() => lang.value !== props.main)
const toTranslate = computed(() => Object.fromEntries(Object.entries(fields.value).filter(([, field]) => hasTranslation(field))))
const shownFields = computed(() => (foreign.value ? toTranslate.value : fields.value))
const multilingual = computed(() => props.locales.length > 1 && Object.keys(toTranslate.value).length > 0)
/** Input still waiting in an editor's pause goes into the language it was typed in. */
async function switchLanguage(next: Locale) {
  if (next === lang.value) return
  await form.flush()
  lang.value = next
}
/** The entry's name for the hints: what is typed, over the stored entry an edit task changes. */
const entryName = () => titleOf(props.brick, { ...(isCreate.value ? {} : props.entry?.data), ...draft.value }, props.main)
const textsAt = (data: Data, leaf: string) => {
  const value = leafValue(data, leaf)
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}
/**
 * A text's state in language `l` once saved: missing, or outdated when its main text changed here while its text in `l`
 * stayed (the save keeps that translation, made from the old main text). A text typed here counts as current.
 */
function stateIn(leaf: string, l: Locale): 'missing' | 'stale' | 'fine' {
  const now = textsAt(draft.value, leaf)
  const was = textsAt(baseline.value, leaf)
  const changed = (locale: Locale) => stableJson(now?.[locale] ?? null) !== stableJson(was?.[locale] ?? null)
  const state = leafTranslation({ draft: now, locale: l, main: props.main, storedMain: undefined, storedForeign: undefined, print: undefined, confirmed: false })
  return state === 'fine' && now?.[l] && changed(props.main) && !changed(l) ? 'stale' : state
}
/** A dot on a language whose texts are missing or outdated (the fields shown, as the switch shows them). */
const gapIn = (l: Locale) => l !== props.main && Object.entries(toTranslate.value).some(([key, field]) => isShown(field, draft.value)
  && [...leavesOf(field, draft.value[key], key).keys()].some((leaf) => stateIn(leaf, l) !== 'fine'))
// The sheet's own translation view: the German as typed here as the source, and no "Englisch stimmt noch" (the sheet saves every
// language at once; an outdated translation is confirmed in Alles bearbeiten, in its own language).
provide(TRANSLATION, {
  state: (leaf) => (foreign.value ? stateIn(leaf, lang.value) : undefined),
  source: (leaf) => textIn(leafValue(draft.value, leaf), props.main),
  mainName: () => languageName(props.main, uiLocale.value),
  hiddenWithout: (leaf) => (hidesUntranslated(props.brick, leaf) ? { title: entryName(), language: languageName(lang.value, uiLocale.value) } : undefined),
})

/** Long texts that lost most of their length (a slip, or a rewrite): a hint, never a block. After the typing pause, as in Alles bearbeiten. */
const typed = refDebounced(draft, 300)
const shrunk = computed(() => (dirty.value ? shrunkTexts(fields.value, baseline.value, typed.value, props.main).map((s) => shrunkHint(s, shown(fields.value[s.key]!.label), { t, format })) : []))

// "Zurückziehen" (here or on Changes), a decision, or a change that makes it no longer fit ends the open proposal the
// untouched form shows (it started from it, or just sent it): the form goes back to the stored values, so nothing
// suggests the old ones are on their way and Speichern does not send them again. Typed input stays.
const startable = (o: typeof mine.value) => o?.status === 'open' && o.fits
watch(mine, (now, before) => {
  if (!(fromProposal.value || waiting.value) || !startable(before) || startable(now) || dirty.value || !seed.value) return
  // The day fields first, as in loadProposal: the form counts them as where it started, not as input.
  ;({ startsOn: startsOn.value, untilOn: untilOn.value, yearly: yearly.value, changeName: changeName.value, otherNames: otherNames.value } = beforeRequest)
  form.load(startValues())
  fromProposal.value = false
})
/**
 * The line of an open own proposal: it waits and Speichern replaces it; it no longer fits; or the input is back at the
 * stored values, so Speichern has nothing to send and only Zurückziehen drops it.
 */
const pendingText = computed(() => {
  const o = mine.value
  if (o?.status !== 'open') return ''
  // A request to publish a draft is for the draft as it is (F1), whatever the form holds: no "wie auf der Website".
  const key = !o.fits ? 'entry.pendingStale' : o.op === 'publish' ? 'entry.pendingDraft' : !form.changed.value.length ? 'entry.pendingSame' : isPeriod.value ? 'period.pending' : 'entry.pending'
  return t(key, { when: whenFull(o.createdAt, props.schema.timeZone, format) })
})

/** "Deinen Vorschlag wieder öffnen": the rejected values, to fix what the approver asked for. */
function reopenOwn() {
  if (!mine.value || !seed.value) return
  loadProposal(startValues(), mine.value)
}


/** A new entry with the same name as one that is already there (e.g. a second "Heute ausgebucht"). */
const twin = computed(() => {
  if (!isCreate.value || !props.existing?.length) return undefined
  const mine = titleOf(props.brick, draft.value, props.main).trim().toLowerCase()
  return props.existing.find((title) => title.trim().toLowerCase() === mine)
})

const confirmClose = ref(false)
const dialog = ref<HTMLDialogElement | null>(null)
// The sheet is a modal <dialog> in the browser's top layer: anything rendered into <body> lies beneath it, unseen and
// out of reach. So every reka portal in the sheet (lists, menus, popovers, tooltips, the library picker; node views
// too, through EditorContent) and the slash menu render into the <dialog> instead, next to the <form>, never inside it.
// A nested ConfigProvider replaces the whole context: pass on what app.vue sets (today only useId).
const reka = injectConfigProviderContext({})
/**
 * After a pick the keyboard person is at the sheet's first field (or its button, for a press with no field), not at
 * "Schließen". Only while the focus is still where the browser put it, so nothing the person focused is taken away.
 */
function focusStart() {
  const d = dialog.value
  const active = document.activeElement
  if (!d || (active && active !== document.body && active !== d && !active.closest('header'))) return
  const first = d.querySelector<HTMLElement>('[data-test="sheet-fields"] :is(input, textarea, select, [contenteditable="true"], [role="switch"]):not([type="hidden"]):not([disabled])')
  ;(first ?? document.getElementById('sheet-primary'))?.focus()
}
const fromPick = computed(() => props.task.kind === 'edit' && !!props.task.pick)
onMounted(() => {
  dialog.value?.showModal()
  if (fromPick.value && ready.value) focusStart()
})
watch(ready, (now) => { if (now && fromPick.value && dialog.value) nextTick(focusStart) })
/**
 * The view that shows an issue: a text in another language there (`name.en`, `days.<rowId>.dish.en`, `image.alt.en`),
 * anything else in the main language, which shows every field (`name.de`, a list column such as `exceptions.<rowId>.when`).
 */
function viewOf(path: string): Locale {
  const other = props.locales.find((l) => l !== props.main && path.endsWith(`.${l}`))
  return other && Object.hasOwn(toTranslate.value, path.split('.')[0]!) ? other : props.main
}
/** Each view marks only its own issues: a German error never sits on the English input, nor the other way round. */
const shownIssues = computed(() => issues.value.filter((issue) => viewOf(issue.path) === lang.value))
/**
 * A refusal about a field this sheet does not show marks nothing here, so the generic line would send the person looking
 * for a mark. Name up to three such fields and where to fix them; more, or one without a label, keeps the generic line.
 */
const outsideLine = computed(() => {
  if (!problem.value) return ''
  const outside = [...new Set(issues.value.map((issue) => issue.path.split('.')[0]!))].filter((key) => !Object.hasOwn(fields.value, key))
  if (!outside.length) return ''
  const named = outside.filter((key) => Object.hasOwn(props.brick.fields, key)).slice(0, 3)
  const sentences = named.map((key) => t('entry.fieldOutside', { field: shown(props.brick.fields[key]!.label), all: t('nav.all') }))
  return named.length < outside.length ? [...sentences, problem.value].join(' ') : sentences.join(' ')
})
watch(issues, (list) => {
  if (!list.length) return
  // The view of the errors; with errors in several, the main language first (fixing a text there clears its others).
  const views = new Set(list.map((issue) => viewOf(issue.path)))
  lang.value = views.size === 1 ? [...views][0]! : props.main
  nextTick(() => dialog.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
})

// Closed while a save was still on its way (offline): the save goes on, and its outcome still reaches the person.
const { show } = useToast()
let leftWhileSaving = false
async function finish(ok: boolean) {
  if (leftWhileSaving) {
    if (!ok) show(problem.value ? t('entry.notSaved', { reason: problem.value }) : t('entry.notSavedReopen'), { tone: 'err' })
    return
  }
  // A proposal keeps the sheet open with the person's input and the waiting line; the toast already said where it went.
  if (ok && !dirty.value && !waiting.value) emit('close')
}
// The publish step (TEMPLATES 7.3): a create task asks what happens to the new entry; an edit of a live entry whether
// the change goes online now or waits unpublished. Only the Veröffentlichen button publishes.
const publishStep = computed(() => isCreate.value || (!!props.entry && props.entry.state !== 'draft'))
/**
 * Only a press on the primary button writes: Enter and Ctrl+S save a draft instead, or (a period sheet, or a save with
 * a day, also on a draft entry) nothing.
 */
const pressOnly = computed(() => publishStep.value || isPeriod.value || !showsDraftButton.value)
/**
 * The time of a planned draft week, for a person who needs a yes and has typed nothing (F1 × A5): the week goes online
 * then by itself, so there is nothing to send and the sheet has no press.
 */
const plannedWeek = computed(() => (isPeriod.value && props.approval && props.entry?.state === 'draft' && !dirty.value ? props.entry.publishAt : undefined))
// A new entry of a collection may go online later ("Später veröffentlichen").
const laterOffered = computed(() => isCreate.value && props.brick.kind === 'collection')
const later = ref(false)
const at = ref('')
/** The instant `at` names (ScheduleField); undefined while it names none or two. */
const picked = ref<number>()
const laterProblem = ref('')
const HOUR = 60 * 60 * 1000
/**
 * The new entry's date field (`publishedOn`) carries a day to come: a line above the buttons says the date holds
 * nothing back (D196), while "Später veröffentlichen" is not open. As the publish panel of Alles bearbeiten.
 */
const ahead = computed(() => (laterOffered.value ? publishedOnAhead(props.brick, draft.value, today.value, props.main) : undefined))
/** "Später veröffentlichen" opens the date and time, suggested as 9:00 at the site on the day to come the entry's date names, else tomorrow, like the publish panel of Alles bearbeiten. */
function toggleLater() {
  later.value = !later.value
  laterProblem.value = ''
  if (later.value && !at.value) at.value = `${ahead.value?.day ?? msToZoned(Date.now() + 24 * HOUR, props.schema.timeZone).slice(0, 10)}T09:00`
  if (later.value) nextTick(() => document.getElementById('sheet-publish-at')?.focus())
}

// Someone removed the entry: bring it back and save the input, or drop it.
const removedHere = computed(() => !isCreate.value && !!props.removed && !!props.entry && !isPeriod.value)
// The days of a task that asks them, and the one press of a today-only task (useTaskDays).
const {
  when, taskEnds, asksYearly, todayOnly, showsDays, showsNameLine, showsOtherNames, otherLocales, otherNameError, showsDraftButton, isYearly, startsOnError, untilError, nameError, datedSaving, shortDay,
  onlyFixes, waitingNotices, lineOf, coveredHint, mayEdit, editChange, edited, holdingEdit, exceptionFrom, daysLabel, secondChange,
  unchangedDay, unchangedHere, todayValues, alreadyHolds, saveDays,
} = useTaskDays({
  props, fields, touched, isCreate, removedHere, publishStep, foreign, today, form, words: { t, format }, switchLanguage, beforeSend, finish,
  inputs: { startsOn, startsOnBad, untilOn, untilBad, yearly, changeName, otherNames },
})
/** The primary button says what it sends: for a sheet with days, the days (useTaskDays). */
const primaryLabel = computed(() => {
  if (busy.value) return offline.value ? t('entry.save.waiting') : t('entry.save.saving')
  // A period task's button names the period and what happens (paper "The Studio").
  // While the person's request to publish the draft week waits, the press saves the draft and asks nothing new (F1).
  if (isPeriod.value && mine.value?.status === 'open' && mine.value.op === 'publish' && mine.value.fits) return t('entry.save.save')
  if (isPeriod.value) return t(`period.${props.approval ? 'send' : wentOffline.value ? 'republish' : 'publish'}${thisPeriod.value ? 'This' : 'Next'}`)
  if (daysLabel.value) return daysLabel.value
  if (!publishStep.value) return t('entry.save.save')
  if (props.approval) return t('entry.publish.review')
  return later.value ? t('entry.publish.schedule') : t('entry.publish.go')
})
const primaryDescribedBy = computed(() => [turnedLine.value ? 'period-turned-line' : '', shrunk.value.length ? 'sheet-shrunk' : '', unchangedHere.value ? 'sheet-unchanged' : ''].filter(Boolean).join(' ') || undefined)
/** Every save goes through here: the buttons, Enter and Ctrl+S. A conflict answer never saves. */
async function save(step: Step = 'publish') {
  // The save button is only aria-disabled (below), so a keyboard press still lands here.
  if (busy.value || !ready.value || removedHere.value || turned.value) return
  laterProblem.value = ''
  // A period sheet writes by its button only: Enter in a field and Ctrl+S save nothing.
  if (isPeriod.value && step === 'draft') return document.getElementById('sheet-primary')?.focus()
  const dated = saveDays(step)
  if (dated) return dated
  let publish: { at?: number } | true | undefined
  if (publishStep.value && !isCreate.value) publish = step === 'draft' ? undefined : true
  else if (publishStep.value && step !== 'draft') {
    if (step === 'later') {
      const problem = scheduleProblem(at.value, props.schema.timeZone, picked.value, Date.now())
      if (problem) {
        if (problem !== 'entry.publish.timeMissing') laterProblem.value = t(problem)
        return
      }
      publish = { at: picked.value }
    } else publish = {}
  }
  if (form.blockers.size) {
    // "Noch richtig?" asks about the choices next to a changed German text, which only the main language shows.
    await switchLanguage(props.main)
    nextTick(() => dialog.value?.querySelector<HTMLElement>('.check button')?.focus())
  }
  beforeSend()
  await finish(await form.save(undefined, publish))
}
/** Cmd/Ctrl+S anywhere in the sheet's form saves like the button, never the browser's "Save page as". */
function onFormKey(event: KeyboardEvent) {
  if (!isModKey(event, 's')) return
  event.preventDefault()
  // Asked "Änderungen verwerfen?": saving is the clear answer, so the question goes and the save runs.
  confirmClose.value = false
  // On the publish step the key keeps the entry off the website: nobody publishes by pressing Ctrl+S.
  save(pressOnly.value ? 'draft' : 'publish')
}
// A conflict answer only merges: while the conflict was open, the entry may have gone online or offline and the
// day may have changed, so a remembered step or day could put the input online unasked. The person then presses the
// button that says what it does now. The line "not saved yet" stays until the next save, and takes the focus: on the
// primary button the next Enter could publish a draft someone published meanwhile.
const merged = ref(false)
/** Whether the entry was online (`publishStep`) when the last save was sent: the line says when that changed since. */
let onlineAtSave: boolean | undefined
const movedSince = ref('')
function beforeSend() {
  merged.value = false
  onlineAtSave = publishStep.value
}
/** A restored copy brings back the online state it was typed in, so a conflict answer after it can say what changed. */
function restoreCopy() {
  const online = localOffer.value?.online
  if (online !== undefined) onlineAtSave = online
  return form.restoreLocal()
}
function afterMerge(ok: boolean) {
  if (!ok) return
  merged.value = true
  movedSince.value = onlineAtSave === undefined || onlineAtSave === publishStep.value ? '' : t(publishStep.value ? 'entry.conflict.nowOnline' : 'entry.conflict.nowOffline')
  nextTick(() => document.getElementById('sheet-merged')?.focus())
}
const keepMine = () => afterMerge(form.keepMine())
const keepBoth = () => afterMerge(form.mergeLists())
/**
 * A sheet whose save has a day: its days, switch and name go through its own step, which the banner cannot
 * take. So it offers only "Wiederherstellen" and "Verwerfen"; a restore saves nothing, and the form comes back with the
 * typed days and its own button.
 */
const restoreOnly = computed(() => removedHere.value && !!when.value)
/** The publish step's second presses ("Speichern", "Später"): a restore and a period task have one press. */
const showsPublishChoices = computed(() => publishStep.value && !restoreOnly.value && !isPeriod.value)
/** "Wartet auf Freigabe": the person's request waits and the form shows it; the close question and an open request's own line stand in its place. */
const showsWaiting = computed(() => waiting.value && !dirty.value && !confirmClose.value && mine.value?.status !== 'open')
async function restoreRemoved(lifeRev: number) {
  const typed = dirty.value
  const task = props.removeTask ? taskRef(props.brickKey, props.removeTask) : undefined
  if (restoreOnly.value) {
    await form.restoreAndSave(lifeRev, task, { toast: t('entry.gone.restoredNotSaved') })
    return
  }
  const ok = await form.restoreAndSave(lifeRev, task)
  // Without input the sheet stays open on the restored entry; with input it closes like after Speichern.
  if (typed) await finish(ok)
}
// The banner's button is gone once the entry is back: the focus goes to the button that saves the days.
watch(removedHere, (now, was) => { if (was && !now && when.value) nextTick(() => document.getElementById('sheet-primary')?.focus()) })
/** Closed while a save is on its way: the save goes on, and a failure still says so (finish). */
function leaveWhileSaving() {
  leftWhileSaving = true
  show(t('entry.saveContinues'))
  emit('close')
}
function requestClose() {
  // A save on its way cannot be taken back by closing; say so instead of offering "Verwerfen" (break-it 9).
  if (busy.value) return leaveWhileSaving()
  // A removed entry: the input stays on this device (the banner says so and has its own "Verwerfen").
  if (dirty.value && !confirmClose.value && !removedHere.value) {
    confirmClose.value = true
    return
  }
  emit('close')
}
/** "Verwerfen" (after "Änderungen verwerfen?", or on a removed entry): the input goes, and so does its local copy. */
function discardAndClose() {
  form.discard()
  emit('close')
}
/** The browser closed the dialog itself (a second back gesture it no longer lets the page refuse): nothing can ask first. */
function onBrowserClose() {
  if (busy.value) return leaveWhileSaving()
  emit('close')
}
/** A close request that is not the Escape key (Android's back gesture): the same guard. */
function onCancel(event: Event) {
  event.preventDefault()
  requestClose()
}
// Escape is the sheet's own key and never becomes the browser's close request: that request asked about discarding
// while only a list was being closed, and Chrome lets a page refuse it just once per user activation, after which the
// <dialog> closed under a sheet the app still held open. On the document, so a key pressed with focus on <body> counts.
function onKeydown(event: KeyboardEvent) {
  // Taken already: the component-block keymap, the find bar, the slash menu.
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
  // A list, popover or picker in the sheet closes first (Escape closes the innermost layer). reka closes it in a window
  // listener that runs after this one and skips a cancelled key, so the key is cancelled after reka's turn; cancelled
  // it must be, or the browser also asks the dialog to close.
  if (dialog.value?.querySelector('[data-dismissable-layer]:not([data-state="closed"])')) {
    window.addEventListener('keydown', (later) => { if (later === event) later.preventDefault() }, { once: true })
    return
  }
  event.preventDefault()
  requestClose()
}
onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <dialog ref="dialog" :class="SHEET_DIALOG" aria-labelledby="sheet-title" @cancel="onCancel" @close="onBrowserClose">
    <ConfigProvider :teleport-to="dialog ?? undefined" :use-id="reka.useId">
      <form class="grid h-[inherit] max-h-[inherit] grid-rows-[auto_1fr_auto]" novalidate @submit.prevent="save(pressOnly ? 'draft' : 'publish')" @keydown="onFormKey">
        <header class="flex items-start justify-between gap-3 border-b bg-card pt-4 pb-3 pr-3 pl-5">
          <div class="grid min-w-0 gap-2">
            <div>
              <h2 id="sheet-title" class="text-lg font-semibold">{{ shown(task.label) }}</h2>
              <p v-if="isPeriod" class="mt-0.5 text-sm text-muted-foreground" data-test="period-line">{{ periodLine }}</p>
              <p v-else-if="entry && brick.kind === 'collection'" class="mt-0.5 text-sm text-muted-foreground">{{ titleOf(brick, entry.data, main) }}</p>
              <p v-if="alreadyHolds" class="mt-1 max-w-prose text-sm text-muted-foreground" data-test="already-holds">{{ alreadyHolds }}</p>
            </div>
            <LanguageSwitch v-if="ready && multilingual" class="justify-self-start" :locales="locales" :model-value="lang" :gap="gapIn" @update:model-value="switchLanguage" />
          </div>
          <Button type="button" variant="ghost" size="icon" class="flex-none rounded-full" :aria-label="t('entry.close')" @click="requestClose">
            <XIcon aria-hidden="true" />
          </Button>
        </header>

        <div class="grid content-start gap-5 overflow-auto px-5 pt-[18px] pb-6">
          <template v-if="!ready">
            <template v-if="prefillError">
              <p :class="PROBLEM" role="alert">{{ prefillProblem }}</p>
              <Button type="button" variant="outline" class="justify-self-start" @click="retry">{{ t('basics.retry') }}</Button>
            </template>
            <p v-else class="text-muted-foreground">{{ t('entry.loading') }}</p>
          </template>
          <template v-else>
            <EntryGoneBanner
              v-if="removedHere && entry"
              :site="site" :brick-key="brickKey" :entry="entry" :dirty="dirty" :busy="busy" :may-restore="!!mayRestore"
              :restore-only="restoreOnly" @restore="restoreRemoved" @discard="discardAndClose"
            />
            <p v-if="wentOffline" class="rounded-md bg-warning/10 px-3 py-2.5 font-semibold text-warning" role="status" data-test="period-offline">{{ form.periodOffline.value || t(thisPeriod ? 'period.wentOfflineThis' : 'period.wentOfflineNext') }}</p>
            <div v-if="goneLine" class="grid gap-2 rounded-md bg-warning/10 px-3 py-2.5" role="status" data-test="period-gone">
              <p class="font-semibold text-warning">{{ goneLine }}</p>
              <Button type="button" variant="outline" size="sm" class="justify-self-start" @click="enterAgain">{{ t('period.enterAgain') }}</Button>
            </div>
            <p v-else-if="plannedWeek !== undefined" class="rounded-md bg-muted px-3 py-2.5 text-sm font-medium" role="status" data-test="period-planned">{{ t('period.planned', { day: whenWeekday(plannedWeek, schema.timeZone, format) }) }}</p>
            <p v-else-if="showsDraftLine" class="rounded-md bg-muted px-3 py-2.5 text-sm font-medium" data-test="period-draft">{{ t('period.draft') }}</p>
            <div v-if="turnedLine" class="grid gap-2 rounded-md bg-warning/10 px-3 py-2.5" role="status" data-test="period-turned">
              <p id="period-turned-line" class="font-semibold text-warning">{{ turnedLine }}</p>
              <Button type="button" variant="outline" size="sm" class="justify-self-start" @click="takeOverPeriod">{{ t('period.takeOver') }}</Button>
            </div>
            <p v-if="copiedLine" class="rounded-md bg-muted px-3 py-2.5 text-sm" data-test="period-copied">{{ copiedLine }}</p>
            <p v-if="takenLine" class="rounded-md bg-warning/10 px-3 py-2.5 font-semibold text-warning" role="status" data-test="period-taken">{{ takenLine }}</p>
            <LocalDraftOffer v-if="localOffer" :saved-at="localOffer.savedAt" :busy="busy" @restore="restoreCopy" @discard="form.dropLocal()" />
            <ConflictPanel
              v-if="conflict"
              :conflict="conflict" :draft="draft" :baseline="baseline" :fields="brick.fields" :locale="main" :main="main"
              :can-keep-both="!!form.listMerge.value" merge-only :busy="busy"
              @keep-mine="keepMine" @take-theirs="form.takeTheirs()" @keep-both="keepBoth"
            />
            <p v-else-if="merged" id="sheet-merged" tabindex="-1" class="rounded-md bg-warning/10 px-3 py-2.5 font-semibold text-warning outline-none" role="status" data-test="merged-input">{{ movedSince ? `${t('entry.conflict.inForm')} ${movedSince}` : t('entry.conflict.inForm') }}</p>
            <div v-if="mine?.status === 'open'" class="flex flex-wrap items-center justify-between gap-x-3 rounded-md bg-warning/10 py-1 pr-1 pl-3" role="status" data-test="own-proposal">
              <p class="py-1.5 font-semibold text-warning">{{ pendingText }}</p>
              <ProposalWithdraw :proposal="mine.proposal" />
            </div>
            <div v-else-if="mine?.status === 'rejected'" class="grid gap-2 rounded-md bg-warning/10 px-3 py-2.5" data-test="own-proposal">
              <p class="font-semibold text-warning [overflow-wrap:anywhere]">{{ t('changes.rejectedBy', { who: mine.decidedBy ? whoText(mine.decidedBy, t) : t('who.member'), reason: mine.reason ?? '' }) }}</p>
              <Button v-if="!fromProposal && !dirty" type="button" variant="outline" size="sm" class="justify-self-start" @click="reopenOwn">{{ t('entry.reopenProposal') }}</Button>
            </div>
            <p v-if="problem" :class="PROBLEM" role="alert">{{ outsideLine || problem }}</p>
            <p v-if="twin" class="rounded-md bg-warning/10 px-3 py-2.5 font-semibold text-warning">{{ t('entry.twin', { title: twin }) }}</p>
            <div v-for="n in waitingNotices" :key="n.id" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-warning/10 py-1 pr-1 pl-3">
              <p class="py-1.5 font-semibold text-warning [overflow-wrap:anywhere]" role="status" data-test="dated-waiting">{{ n.text }}</p>
              <Button v-if="mayEdit(n)" type="button" variant="outline" size="sm" @click="editChange(n)">{{ t('dated.edit') }}</Button>
              <p v-if="lineOf(n)" class="basis-full pb-1.5 text-sm text-warning" :data-test="lineOf(n)!.test">{{ lineOf(n)!.text }}</p>
            </div>
            <template v-if="todayOnly">
              <p v-if="todayValues" class="font-semibold" data-test="today-values">{{ onlyFixes ? t('dated.todayOnlyPlain') : t('dated.todayOnlyValues', { changes: todayValues }) }}</p>
              <p data-test="today-only">{{ t('dated.todayOnly') }}</p>
            </template>
            <p v-if="foreign" class="text-sm text-muted-foreground">{{ t('entry.foreignHint') }}</p>
            <div class="contents" :inert="datedSaving" :aria-busy="datedSaving || undefined" data-test="sheet-fields">
              <template v-for="(field, key) in shownFields" :key="`${lang}:${key}`">
                <GinkoField
                  v-show="isShown(field, draft)"
                  :field="field"
                  :model-value="draft[key]"
                  :baseline="isCreate || form.isCreate.value ? initial[key] : baseline[key]"
                  :path="String(key)"
                  :locale="lang"
                  :locales="locales"
                  :issues="shownIssues"
                  :hint-id="coveredHint(String(key)) ? coveredId(String(key)) : undefined"
                  @update:model-value="form.setField(String(key), $event)"
                />
                <!-- The form edits the normal value; an exception that holds today covers it on the website. -->
                <p v-if="coveredHint(String(key))" v-show="isShown(field, draft)" :id="coveredId(String(key))" class="-mt-2 text-sm font-medium text-muted-foreground" data-test="covered-hint">{{ coveredHint(String(key)) }}</p>
                <FactUses v-if="factQuotes(String(key))?.length" v-show="isShown(field, draft)" :slug="site" :quotes="factQuotes(String(key))!" class="-mt-2" />
              </template>
              <div v-if="showsDays && holdingEdit" class="grid gap-1" role="group" aria-labelledby="sheet-fixed-from" data-slot="field" data-test="fixed-from">
                <p id="sheet-fixed-from" class="text-sm font-medium">{{ t('dated.startsOn') }}</p>
                <p class="font-semibold">{{ shortDay(holdingEdit.from) }}</p>
                <p class="text-sm text-muted-foreground">{{ t('dated.fromFixed') }}</p>
              </div>
              <StartsOnField v-else-if="showsDays" id="sheet-starts-on" v-model="startsOn" v-model:bad="startsOnBad" optional :hint="taskEnds ? t(isYearly ? 'dated.yearlyHint' : 'dated.startsOnHintToday') : undefined" :earliest="taskEnds ? earliestStart(today, isYearly) : undefined" :time-zone="schema.timeZone" :error="startsOnError" :status="unchangedDay ? t('dated.nothingChanged') : secondChange" />
              <StartsOnField v-if="showsDays && taskEnds" id="sheet-until" v-model="untilOn" v-model:bad="untilBad" :label="t('dated.until')" :earliest="startsOn || earliestStart(today, isYearly)" :latest="isYearly ? latestYearlyUntil(exceptionFrom) : undefined" :time-zone="schema.timeZone" :error="untilError" />
              <!-- Under "Gilt bis", in this order. While the edited row holds, `yearly` stays as it is both ways;
                   the sentence says why for a yearly row only (the one-off case has none yet). -->
              <FieldFrame v-if="showsDays && asksYearly" id="sheet-yearly" inline :label="t('dated.yearly')" :hint="holdingEdit ? (holdingEdit.yearly ? t('dated.yearlyWhileHolding', { area: t('nav.all') }) : t('dated.yearlyOnWhileHolding')) : undefined">
                <template #default="{ describedBy }">
                  <Switch id="sheet-yearly" v-model="yearly" :disabled="holdingEdit !== undefined" :aria-describedby="describedBy" />
                </template>
              </FieldFrame>
              <FieldFrame v-if="showsNameLine" id="sheet-name" :label="t(todayOnly || onlyFixes ? 'dated.reason' : 'dated.name')" optional :hint="todayOnly ? undefined : t(onlyFixes ? 'dated.reasonHint' : 'dated.nameHint')" :errors="nameError ? [nameError] : []">
                <template #default="{ describedBy, invalid }">
                  <Input id="sheet-name" v-model="changeName" class="max-w-80" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                </template>
              </FieldFrame>
              <!-- The name in the site's other languages, outside the language tabs: empty shows the main name there. -->
              <template v-if="showsOtherNames">
                <FieldFrame
                  v-for="(locale, i) in otherLocales" :id="`sheet-name-${locale}`" :key="locale" :label="t(todayOnly || onlyFixes ? 'dated.reasonIn' : 'dated.nameIn', { language: languageName(locale, uiLocale) })" optional
                  :hint="i === otherLocales.length - 1 ? t('dated.nameInHint', { name: changeName.trim() }) : undefined" :errors="otherNameError[locale] ? [otherNameError[locale]!] : []"
                >
                  <template #default="{ describedBy, invalid }">
                    <Input :id="`sheet-name-${locale}`" v-model="otherNames[locale]" class="max-w-80" autocomplete="off" :aria-invalid="invalid" :aria-describedby="describedBy" />
                  </template>
                </FieldFrame>
              </template>
            </div>
          </template>
        </div>

        <footer class="flex flex-wrap items-center gap-2 border-t bg-card px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <p v-if="showsWaiting" class="basis-full font-medium text-warning" role="status">{{ t('changes.waitsForYes') }}</p>
          <p v-if="offline" class="basis-full text-sm font-medium text-warning" role="status">{{ t('entry.save.offlineKept') }}</p>
          <template v-if="confirmClose">
            <p class="basis-full font-semibold" role="alert">{{ t('entry.discard.question') }}</p>
            <Button type="button" variant="destructive" @click="discardAndClose">{{ t('entry.discard.confirm') }}</Button>
            <Button type="button" variant="outline" @click="confirmClose = false">{{ t('entry.discard.keepEditing') }}</Button>
          </template>
          <template v-else>
            <p v-if="shrunk.length" id="sheet-shrunk" class="basis-full text-sm text-muted-foreground">{{ shrunk.join(' ') }}</p>
            <p v-if="unchangedHere" id="sheet-unchanged" class="basis-full text-sm font-medium text-warning" role="status">{{ t('dated.nothingChanged') }}</p>
            <p v-if="ahead && !later" class="basis-full rounded-md bg-warning/10 px-3 py-2.5 text-sm font-medium text-warning" role="status" data-test="date-ahead">{{ t('entry.publish.dateAhead', { field: ahead.field, day: shortDay(ahead.day), later: t('entry.publish.laterOpen') }) }}</p>
            <div v-if="publishStep && later" class="grid basis-full gap-2" data-test="publish-later" @keydown.enter.prevent="save('later')">
              <label for="sheet-publish-at" class="text-sm font-medium">{{ t('entry.publish.dateTime') }}</label>
              <ScheduleField v-model:local="at" v-model:picked="picked" :zone="schema.timeZone" input-id="sheet-publish-at" />
              <p v-if="laterProblem" class="text-sm font-medium text-destructive" role="alert">{{ laterProblem }}</p>
            </div>
            <!-- aria-disabled, not disabled: a disabled button cannot keep the focus, so a keyboard save would drop it to the page top. -->
            <!-- On the publish step only a press on this button publishes (Enter in a field saves a draft, like Ctrl+S); with the time open it plans instead, so there is one primary per state. -->
            <Button v-if="!restoreOnly && plannedWeek === undefined" id="sheet-primary" :type="pressOnly ? 'button' : 'submit'" class="flex-1" aria-keyshortcuts="Meta+S Control+S" :aria-describedby="primaryDescribedBy" :aria-disabled="busy || !ready || removedHere || turned ? 'true' : undefined" @click="pressOnly && save(later ? 'later' : 'publish')">{{ primaryLabel }}</Button>
            <template v-if="showsPublishChoices">
              <!-- With a day, Speichern (unpublished) would drop it: the day's button is the one way. -->
              <Button v-if="showsDraftButton" type="button" variant="outline" :aria-disabled="busy || !ready || removedHere ? 'true' : undefined" @click="save('draft')">{{ isCreate ? t('entry.publish.asDraft') : t('entry.save.save') }}</Button>
              <Button v-if="laterOffered" type="button" variant="outline" :aria-expanded="later" @click="toggleLater">{{ t('entry.publish.laterOpen') }}</Button>
            </template>
            <Button type="button" variant="ghost" @click="requestClose">{{ t('entry.cancel') }}</Button>
          </template>
        </footer>
      </form>
    </ConfigProvider>
  </dialog>
</template>
