// Opening a task (slice 6): the open sheet and the pick list, the reads they need, starting a task, removing an entry.
// Today and the website view both run tasks through this one composable and show its sheets with <TaskHost>; no page
// holds a second copy of this logic.
import { taskShape } from '@lupinum/ginko/internal'
import { api } from '#convex/api'
import type { EntryUses, TrashOverflow } from '../components/EntryRemoveDialog.vue'
import { taskRef, titleOf, type Task } from '../utils/content'
import { shownLabel } from '../utils/labels'
import { earlierOf, entryIn, periodOfTask, repeatsOf } from '../utils/periods'
import type { OwnRow } from '../utils/today'
import type { Entry } from './useSiteData'

type SiteData = Awaited<ReturnType<typeof useSiteData>>

export interface TaskRunnerInput {
  /** The entries of a collection brick the page holds (a period task finds its period's entry and the one to copy). */
  entriesOf: (key: string) => Entry[]
  /** The entry of a single brick, when it exists. */
  singleOf: (key: string) => Entry | undefined
  /** Whether those entries have loaded: a task with a day or a period and an edit of a single wait for them. */
  loaded: () => boolean
  /** The person's remove task of a brick, if they hold one: the sheet offers it, and it lets them restore. */
  removeTaskOf: (key: string) => Task | undefined
  /** The task a rejected own proposal was made with, when the person still holds it ("Korrigieren"). */
  fixTask?: (key: string, p: OwnRow) => Task | undefined
}

export type TaskRunner = ReturnType<typeof useTaskRunner>

export function useTaskRunner(s: SiteData, input: TaskRunnerInput) {
  const { locale } = useI18n()
  const ops = useOps(s.slug)

  // The open sheet: a task, and for edit tasks the entry; `reopen` is a rejected own proposal it starts from. A period task
  // (`repeats`) carries its period, the entry it found there, and the earlier entry a new period copies (`copyId`, null for
  // none); `adopted`: the sheet took over the entry someone made meanwhile and stays open while it loads.
  const open = ref<{ key: string; task: Task; entryId?: string; reopen?: string; period?: { start: string; end: string }; copyId?: string | null; adopted?: boolean } | null>(null)
  /** The open task's entry, live: the sheet sees changes others save meanwhile, and keeps it when someone removes it (N1). */
  const openRead = useConvexQuery(api.entries.get, () => (open.value?.entryId ? { site: s.slug.value, entry: open.value.entryId } : 'skip'))
  const { entry: openEntry, removed: openRemoved } = useKeptEntry(
    () => open.value?.entryId,
    () => { const e = openRead.data.value; return e && !e.deleted && e._id === open.value?.entryId ? e : undefined },
  )
  /** The earlier entry a new period starts from, whole (the Today list holds slim rows). */
  const copyRead = useConvexQuery(api.entries.get, () => (open.value?.copyId ? { site: s.slug.value, entry: open.value.copyId } : 'skip'))
  const copyEntry = computed(() => {
    // No copy (another task, an entry exists, no earlier one): null; still loading: undefined, and the sheet waits.
    if (!open.value?.copyId) return null
    const e = copyRead.data.value
    return e && !e.deleted && e._id === open.value?.copyId ? e : undefined
  })
  /** A create task points out a new entry that is already there (same title, still on the website). */
  const twinRead = useConvexQuery(api.entries.titles, () => (open.value?.task.kind === 'create' && s.schema.value?.bricks[open.value.key]?.kind === 'collection' ? { site: s.slug.value, brick: open.value.key, language: locale.value } : 'skip'))
  const existing = computed(() => {
    const brick = open.value ? s.schema.value?.bricks[open.value.key] : undefined
    if (!brick || !twinRead.data.value) return undefined
    return twinRead.data.value.filter((e) => e.until === undefined || e.until >= s.today.value).map((e) => e.title ?? shownLabel(brick.label, s.main.value))
  })
  const picking = ref<{ key: string; task: Task } | null>(null)
  // The pick list groups by a choice field and shows prices, so it reads the entries of its one brick while open: slim
  // rows (titles, choices, prices), not whole entries; the sheet that edits the pick reads it whole.
  const pickRead = useConvexQuery(api.entries.ofBricks, () => (picking.value ? { site: s.slug.value, bricks: [picking.value.key], slim: true } : 'skip'))

  // Closing the sheets returns the focus to the button that started the task; the sheets are removed, so the browser has nowhere to put it back.
  let launcher: HTMLElement | null = null
  watch([open, picking], ([sheet, pick]) => {
    if (sheet || pick || !launcher) return
    const button = launcher
    launcher = null
    nextTick(() => { if (button.isConnected) button.focus() })
  })

  /** Remembers what started a sheet: the given element (the "⋯" trigger of a menu item), else the focused one. */
  function launchedFrom(el?: HTMLElement) {
    if (el) launcher = el
    else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) launcher = document.activeElement
  }

  /**
   * A task waits for the entries: a week's task would open as an empty week without last week's copy, and a task with a
   * day could be pressed although it is entered already (rule 3 reads the values of today from them). An edit of a
   * single would open an empty sheet over its stored values.
   */
  const waits = (key: string, task: Task) =>
    !input.loaded() && (taskShape(task).time !== 'now' || (task.kind === 'edit' && s.schema.value?.bricks[key]?.kind === 'single'))

  function start(key: string, task: Task, from?: HTMLElement) {
    if (waits(key, task)) return
    launchedFrom(from)
    const brick = s.schema.value!.bricks[key]!
    const repeats = repeatsOf(brick)
    if (task.kind === 'period' && repeats) {
      // The period as the server will read it at the press; its entry, else the newest earlier one to copy.
      const schema = s.schema.value!
      const period = periodOfTask(schema, repeats, task, s.today.value)
      const entry = entryIn(schema, repeats, input.entriesOf(key), period)
      open.value = { key, task, period, entryId: entry?._id, copyId: entry || !repeats.copyLast ? null : earlierOf(schema, repeats, input.entriesOf(key), period)?._id ?? null }
      return
    }
    if (task.kind === 'remove' || (task.kind === 'edit' && brick.kind === 'collection')) {
      picking.value = { key, task }
      return
    }
    open.value = { key, task, entryId: task.kind === 'edit' ? input.singleOf(key)?._id : undefined }
  }
  /** "Korrigieren": the rejected proposal's task on its entry, starting from the proposal's values. */
  function fix(key: string, p: OwnRow) {
    const task = input.fixTask?.(key, p)
    if (!task || !p.entry) return
    launchedFrom()
    open.value = { key, task, entryId: p.entry, reopen: p.proposal }
  }

  function picked(entry: Entry) {
    const p = picking.value!
    picking.value = null
    if (p.task.kind === 'remove') return removeEntry(p.key, entry, p.task)
    open.value = { key: p.key, task: p.task, entryId: entry._id }
  }

  /** Entries whose removal is on its way, one per row: a row that finishes does not unlock another that still runs. */
  const removing = reactive(new Set<string>())
  const convex = useConvex()
  /**
   * An entry other entries point at (N5), or one whose removal deletes older removed entries for good (a full trash): the
   * remove question with those lists. Other entries go at once, as before.
   */
  const askRemove = ref<{ key: string; entry: Entry; task: Task; uses: EntryUses; overflow: TrashOverflow } | null>(null)
  async function removeEntry(key: string, entry: Entry, task: Task) {
    removing.add(entry._id)
    try {
      // A failed lookup does not stop the removal: it only warns.
      const [uses, overflow] = await Promise.all([
        convex.query(api.entries.usedBy, { site: s.slug.value, entry: entry._id }).catch(() => []),
        convex.query(api.entries.trashOverflow, { site: s.slug.value, entry: entry._id }).catch(() => []),
      ])
      if (uses.length || overflow.length) askRemove.value = { key, entry, task, uses, overflow }
      else await removeNow(key, entry, task)
    } finally {
      removing.delete(entry._id)
    }
  }
  async function removeNow(key: string, entry: Entry, task: Task) {
    await ops.removeEntry(entry._id, entry.lifeRev, taskRef(key, task), titleOf(s.schema.value!.bricks[key]!, entry.data, s.main.value), entry.state === 'draft')
  }
  async function confirmRemove() {
    const ask = askRemove.value
    if (!ask) return
    removing.add(ask.entry._id)
    try {
      await removeNow(ask.key, ask.entry, ask.task)
      askRemove.value = null
    } finally {
      removing.delete(ask.entry._id)
    }
  }

  /** A listed entry opens in its edit task's sheet; the row gets the focus back. */
  function openRow(key: string, task: Task, entryId: string) {
    launchedFrom()
    open.value = { key, task, entryId }
  }

  // Reactive, so a template reads `runner.open` without `.value`. The site data stays out: reactive would unwrap its refs.
  return reactive({
    open, openEntry, openRemoved, copyEntry, existing, picking, pickRead, removing, askRemove,
    removeTaskOf: input.removeTaskOf, waits, start, fix, picked, openRow, removeEntry, confirmRemove,
  })
}
