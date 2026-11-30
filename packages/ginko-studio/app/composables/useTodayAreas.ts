// What Today (UI.md 3) reads and shows per area, without the page: the sections (every brick with tasks the person may
// do, schema order, one card each), each section's state (status line, the lines of the changes that hold today, own
// proposals, timed rows) as one `View`, "Wartet auf dich" and the verdict line.
// The sheets and the writes stay on the page. Generic: nothing here knows the restaurant.
import type { Brick, CollectionBrick, Json } from '@lupinum/ginko'
import { dayStartIn, nextPeriod, putsOnline, runningPeriod, shownUntil, type TodayLine } from '@lupinum/ginko/internal'
import { api } from '#convex/api'
import type { Entry } from './useSiteData'
import { allAccess } from './useAll'
import { useLocalDraftRows } from './useLocalDraftRows'
import { useTextOf } from './useTextOf'
import { displayValue, formatDay, taskRef, titleOf, type Task } from '../utils/content'
import { shownLabel } from '../utils/labels'
import { pressable, rowFlags, taskSplit, todayDrafts, valuesToday, waitingOf, type OwnRow, type Split } from '../utils/today'
import { liftOf, todayLine } from '../utils/datedLines'
import { whenFull } from '../utils/when'
import { entryIn, periodOfTask, repeatsOf } from '../utils/periods'

export interface Section {
  key: string
  brick: Brick
  /** The tasks of this brick the person may do, schema order. */
  tasks: Task[]
  remove?: Task
  /** Time-limited collections list their entries (drafts apart, TodayDrafts). */
  listed: Entry[]
  /** "Entfernen" on each row (a timed list of at most 10 real rows), else the remove task is in "⋯". */
  removeOnRows: boolean
  /** Buttons and "⋯" (taskSplit), without a today-only press that is entered already (rule 3). */
  split: Split
}

export interface Row {
  e: Entry
  title: string
  /** What a tap opens (rowTarget); undefined: plain text. */
  target: { task: Task } | { to: string } | undefined
  timing: { text: string; dim: boolean }
  /** Shown labels of the yes/no fields set on it ("Ausgebucht", rowFlags). */
  flags: string[]
}

export interface Listing {
  /** The rows shown: current ones (5 while collapsed, else up to LISTED), then the expired ones on request. */
  rows: Row[]
  /** The list is cut at LISTED: link to the area. */
  more: boolean
  /** Expired rows behind "Abgelaufene anzeigen". */
  hiddenExpired: number
  /** Current rows behind "{n} weitere anzeigen"; 0 when expanded or short. */
  collapsed: number
}

/**
 * A change with an end that holds today on a single (slice 6): its line (datedLines `todayLine`) and, when the person
 * may lift it (rule 4), the button and the question asked first.
 */
export interface HeldView {
  id: string
  text: string
  lift?: { label: string; question?: string; task?: string; said: 'taken' | 'ended' }
}

export interface View {
  /** `open`: the hours line of an open day in two parts ("Open today" and the times), for the large time on the card. */
  status?: { text: string; due: boolean; hours: boolean; open?: { lead: string; times: string; count: number } }
  /** sites.today is loading and this brick can have a line: a skeleton holds its place. */
  statusPending: boolean
  held: HeldView[]
  waiting: OwnRow[]
  rejected: OwnRow[]
  listing: Listing
  /** entries.ofBricks is loading and this is a timed list: row skeletons. */
  /** The rows of a timed list: loading (skeleton), unknown (the read failed before it had data: show nothing) or ready. */
  rows: 'loading' | 'unknown' | 'ready'
  due: boolean
  split: Split
}

/** Rows a timed collection lists at most; the area list has the rest. */
export const LISTED = 50
/** Above this many current rows a list shows COLLAPSED and "{n} weitere anzeigen". */
const LONG = 10
const COLLAPSED = 5

export function useTodayAreas(s: Awaited<ReturnType<typeof useSiteData>>) {
  const { t, format, locale } = useI18n()

  /** A collection whose entries only show for a time: Today lists them. */
  const isTimed = (brick: Brick) => brick.kind === 'collection' && !!brick.showUntil
  /** The bricks with tasks this person may do, in schema order. */
  const withTasks = computed(() => s.bricks.value.filter(([key, brick]) => (brick.tasks ?? []).some((t) => s.may(key, t))))
  /**
   * The entries this page shows or reads its state from (slim rows): the singles and collections with tasks (a
   * collection's drafts and unpublished changes). Nothing else is read here.
   */
  const shownBricks = computed(() => {
    const keys = new Set<string>()
    for (const [key, brick] of withTasks.value) {
      // A collection's drafts and unpublished changes wait on Heute (TodayDrafts).
      keys.add(key)
    }
    return [...keys]
  })
  // Slim rows: collection entries carry only their titles, dates and small fields, so a timed collection near the site
  // budget stays a small live answer; a sheet reads the entry it edits whole (openRead). Still read in the browser
  // only: 2,000 entries with long text titles can pass the 1 MiB a server-rendered query may send.
  const shownRead = useConvexQuery(api.entries.ofBricks, () => (shownBricks.value.length ? { site: s.slug.value, bricks: shownBricks.value, slim: true } : 'skip'), { server: false })
  /** A collection's live entries in the site's order; a single's one entry. */
  const entriesOf = (key: string): Entry[] => (shownRead.data.value ?? []).filter((e) => e.brick === key)
  const singleOf = (key: string): Entry | undefined => entriesOf(key)[0]

  /** Each row has "Entfernen" while a timed list has at most 10 real rows (counted on all of them, not the shown ones). */
  const removeOnRows = (brick: Brick, listed: Entry[]) => isTimed(brick) && listed.length <= LONG
  const sections = computed<Section[]>(() => {
    const parts = withTasks.value.map(([key, brick]) => {
      const tasks = (brick.tasks ?? []).filter((t) => s.may(key, t))
      // Drafts are not on the website: they have their own list (TodayDrafts).
      const listed = isTimed(brick) ? entriesOf(key).filter((e) => e.state !== 'draft') : []
      return { key, brick, tasks, remove: tasks.find((t) => t.id === 'remove'), listed, removeOnRows: removeOnRows(brick, listed) }
    })
    return parts.map((p) => {
      // Rule 3: a single's today-only press whose values hold today already is no button (its line stands instead).
      const single = p.brick.kind === 'single' ? singleOf(p.key) : undefined
      const today = single ? valuesToday(single.data as Record<string, Json>, single.holding) : undefined
      return { ...p, split: taskSplit(today ? p.tasks.filter((t) => pressable(t, today)) : p.tasks, p.removeOnRows) }
    })
  })

  /** Unsaved input kept in this browser opens where it was typed: Content, or a create task's sheet here. */
  const { editable } = allAccess(s)
  const openable = computed(() => editable.value.map(([key]) => key))
  const createTaskOf = (key: string, id: string) => sections.value.find((sec) => sec.key === key)?.tasks.find((t) => t.id === id && t.kind === 'create')
  const localRows = useLocalDraftRows({
    get slug() { return s.slug.value },
    get schema() { return s.schema.value! },
    get main() { return s.main.value },
    get bricks() { return openable.value },
    taskOf: createTaskOf,
    periodTaskOf: (key, start) => {
      const sec = sections.value.find((x) => x.key === key)
      const repeats = sec && repeatsOf(sec.brick)
      return repeats ? sec.tasks.find((t) => t.kind === 'period' && periodOfTask(s.schema.value!, repeats, t, s.today.value).start === start) : undefined
    },
  })

  /**
   * What a tap on a listed entry opens: the sheet of the task `edit` (by its id, never the first edit task) when the
   * person has it, else the entry in Content when they may edit it there, else nothing (the row is plain text then).
   */
  function rowTarget(sec: Pick<Section, 'key' | 'tasks'>, entry: Entry): Row['target'] {
    const task = sec.tasks.find((t) => t.id === 'edit')
    if (task) return { task }
    if (s.isManager.value) return { to: `/s/${s.slug.value}/all/${sec.key}/${entry._id}` }
    return undefined
  }
  /** Sections whose expired entries the person asked to see. */
  const expiredShown = reactive(new Set<string>())
  /** Sections whose long current list the person opened past the first COLLAPSED rows. */
  const expanded = reactive(new Set<string>())
  // What is on the website now or later comes first, at most LISTED (the area list has the rest); the expired entries
  // follow only on request: the LISTED that ended last, in the list's order. A collection of 450 events stays a short
  // page, and the area list is linked whenever a group is cut. A long current list shows its first rows until opened.
  const listings = computed<Record<string, Listing>>(() => Object.fromEntries(sections.value.map((sec) => {
    const brick = sec.brick as CollectionBrick
    const rows = sec.listed.map((e): Row => {
      const flags = rowFlags(brick, sec.tasks, valuesToday(e.data as Record<string, Json>, e.holding)).map((f) => shownLabel(brick.fields[f]!.label, s.main.value))
      return { e, title: titleOf(brick, e.data, s.main.value), target: rowTarget(sec, e), timing: timing(brick, e), flags }
    })
    const current = rows.filter((r) => !r.timing.dim)
    const expired = rows.filter((r) => r.timing.dim)
    const showExpired = expiredShown.has(sec.key)
    const open = showExpired || expanded.has(sec.key) || current.length <= LONG
    const endOf = (r: Row) => shownUntil(sec.brick, r.e.data, s.schema.value!.week) ?? ''
    const latest = new Set(expired.toSorted((a, b) => endOf(b).localeCompare(endOf(a))).slice(0, LISTED))
    const shown = current.slice(0, open ? LISTED : COLLAPSED)
    return [sec.key, {
      rows: [...shown, ...(showExpired ? expired.filter((r) => latest.has(r)) : [])],
      more: current.length > LISTED || (showExpired && expired.length > LISTED),
      hiddenExpired: showExpired ? 0 : expired.length,
      collapsed: Math.min(current.length, LISTED) - shown.length,
    }]
  })))

  /** The rows list of section `key`: the first list in its card. */
  const listOf = (key: string) => document.getElementById(`b-${key}`)?.closest('section')?.querySelector<HTMLElement>('ul')
  /**
   * Shows a section's expired entries, after its whole current list. The button goes away, so focus moves to where they
   * start: the first expired row when it opens something, else the list.
   */
  function showExpired(key: string) {
    expiredShown.add(key)
    nextTick(() => {
      const list = listOf(key)
      const row = list?.querySelector('li[data-dim] > :first-child')
      if (row instanceof HTMLButtonElement || row instanceof HTMLAnchorElement) row.focus()
      else list?.focus()
    })
  }
  /** Opens a collapsed list in place; focus moves to the first row that was hidden (its first focusable element), else the list. */
  function expand(key: string) {
    expanded.add(key)
    nextTick(() => {
      const list = listOf(key)
      const target = list?.querySelectorAll('li')[COLLAPSED]?.querySelector<HTMLElement>('button, a[href]')
      ;(target ?? list)?.focus()
    })
  }

  /** "until 8.10." / the date range / "expired on 7.10." for a timed entry. */
  function timing(brick: CollectionBrick, entry: Entry): { text: string; dim: boolean } {
    const vis = brick.showUntil
    if (!vis) return { text: '', dim: false }
    const today = s.today.value
    const until = shownUntil(brick, entry.data, s.schema.value!.week)
    if (!until) return { text: t('site.status.noEnd'), dim: false }
    const visible = until >= today
    if (brick.fields[vis.field]?.type === 'daterange') return { text: displayValue({ type: 'daterange', label: '' }, entry.data[vis.field], s.main.value, { t, format, currency: s.schema.value!.currency }), dim: !visible }
    return visible ? { text: until === today ? t('site.status.untilToday') : t('site.status.until', { date: formatDay(until, format) }), dim: false } : { text: t('site.status.expired', { date: formatDay(until, format) }), dim: true }
  }

  /**
   * The lines of a single's changes with an end that hold today, the newest start first (the one the website shows),
   * with the lift the person may send (rule 4). A yearly change has no lift here: it would go for every year, so it is
   * ended in the entry form (round Q-15).
   */
  function heldOf(sec: Section): HeldView[] {
    const entry = sec.brick.kind === 'single' ? singleOf(sec.key) : undefined
    const words = { t, format, currency: s.schema.value!.currency }
    return [...(entry?.holding ?? [])].sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0)).map((h) => {
      const lift = liftOf(h, s.today.value)
      return {
        id: h.id,
        text: todayLine(h, sec.brick, s.today.value, s.main.value, words),
        ...(h.lift && !h.yearly ? { lift: { label: t(lift.label), said: lift.said, ...(lift.question ? { question: t(lift.question) } : {}), ...(h.lift.task ? { task: h.lift.task } : {}) } } : {}),
      }
    })
  }

  // Each section's status line and whether it is due (sites.today): browser only, it reads all entries of the task
  // bricks and should not slow the server render. The managers' review count too, like every reader of it: the layout's
  // rail badge cannot read it on the server (the role is not known yet there), and a count a page read on the server
  // reaches the rail while it hydrates, so the rail's badge would not match the server's HTML.
  const statusRead = useConvexQuery(api.sites.today, () => ({ site: s.slug.value }), { server: false })
  const stateOf = (key: string) => statusRead.data.value?.find((x) => x.brick === key)
  const reviewRead = useConvexQuery(api.proposals.count, () => (s.isManager.value ? { site: s.slug.value } : 'skip'), { server: false })
  /**
   * A section needs doing (filled first button, UI.md 3): its status is due, or its running period has no entry (rule 4
   * of `repeats`, not while the person's own request for it waits; both from sites.today).
   */
  const isDue = (key: string) => !!stateOf(key)?.due

  /** A day's opening times in words: "11:30–14:30, 17:30–22:00". */
  const timesOf = (ranges: readonly (readonly [string, string])[]) => new Intl.ListFormat(locale.value, { style: 'short', type: 'unit' }).format(ranges.map(([from, to]) => `${from}–${to}`))
  /** The words of a status line; "<n> online" only when the list is cut (`folded`), else null for a count. */
  function statusText(brick: Brick, line: TodayLine, folded: boolean): string | null {
    const title = (value: string | null) => value ?? shownLabel(brick.label, s.main.value)
    switch (line.kind) {
      case 'next': return t('server.status.next', { title: title(line.title), date: formatDay(line.date, format) })
      case 'count': return line.ending > 0 ? t('server.status.ending', { count: line.ending }) : folded ? t('server.status.online', { count: line.online }) : null
      case 'missing': return t('server.status.missing', { count: line.count, field: shownLabel(brick.fields[line.field]?.label ?? line.field, s.main.value) })
      case 'age': return line.weeks > 0 ? t('server.status.age', { title: title(line.title), weeks: line.weeks }) : t('server.status.ageThisWeek', { title: title(line.title) })
      case 'drafts': return t('server.status.drafts', { drafts: line.drafts, scheduled: line.scheduled })
      // One renderer per rule, keyed by its name (D6).
      case 'rule': {
        // Only the opening-hours rule has these words; another rule gets none until it has its own.
        if (line.rule !== 'opening-hours') return null
        const today = line.today
        if ('ranges' in today) return t('server.status.open', { ranges: timesOf(today.ranges) })
        if ('unknown' in today) return t('server.status.hoursUnknown')
        return today.reason ? t('server.status.closedBecause', { reason: shownLabel(today.reason, s.main.value) }) : t('server.status.closed')
      }
    }
  }
  /** A section's status line: words, and whether it is due. */
  function sectionStatus(sec: Section): View['status'] {
    const state = stateOf(sec.key)
    // A brick with `repeats`: this week missing or online, and the coming week once it is entered (paper "The Studio").
    // Due comes from the server (rule 4: not for a person whose own request for this week waits).
    const repeats = repeatsOf(sec.brick)
    if (repeats) {
      const schema = s.schema.value
      // sites.today leaves out a brick that has no line and is not due: once it has answered, no row means not due.
      if (!schema || statusRead.data.value === undefined || shownRead.data.value === undefined) return undefined
      const entryOf = (period: { start: string; end: string }) => entryIn(schema, repeats, entriesOf(sec.key), period)
      // This week: online, or entered as a draft (planned or not) that is not online yet (P-9); for an owner or admin, a
      // draft that someone else asked to publish waits for their yes (slice 5, F1: it is not due then).
      const now = entryOf(runningPeriod(repeats, schema.week, s.today.value))
      const waitsForYou = s.isManager.value && !!now?.requests?.some((r) => !r.mine && putsOnline(r.op))
      const parts = [t(!now ? 'period.thisMissing' : now.state !== 'draft' ? 'period.thisOnline' : waitsForYou ? 'period.thisWaitsYou' : 'period.thisNotOnline')]
      // Next week: entered when it is online or planned to go online by its first day; else a draft (P-9).
      const next = nextPeriod(repeats, schema.week, s.today.value)
      const coming = entryOf(next)
      const plannedByStart = coming?.publishAt !== undefined && coming.publishAt <= dayStartIn(next.start, schema.timeZone)
      if (coming) parts.push(t(coming.state !== 'draft' || plannedByStart ? 'period.nextEntered' : 'period.nextDraft'))
      return { text: parts.join(' '), due: !!state?.due, hours: false }
    }
    const line = state?.line
    const text = line ? statusText(sec.brick, line, !!listings.value[sec.key]?.more) : null
    if (!text) return undefined
    const opening = line!.kind === 'rule' && line!.rule === 'opening-hours' ? line! : undefined
    const status: NonNullable<View['status']> = { text, due: state!.due, hours: !!opening }
    // The sentence ends with the times in every language we have; one that does not keeps the plain line.
    if (opening && 'ranges' in opening.today) {
      const times = timesOf(opening.today.ranges)
      if (text.endsWith(times) && text.length > times.length) status.open = { lead: text.slice(0, -times.length).trim(), times, count: opening.today.ranges.length }
    }
    return status
  }
  /** A brick that can have a status line: a skeleton holds its place while sites.today loads. */
  const canHaveLine = (brick: Brick) => !!brick.status || brick.kind === 'collection'

  // The person's own proposals (proposals.mine), rendered on the server so "Wartet auf dich" comes with the first
  // paint: each section says what of theirs waits for approval; a rejection is a tile with "Korrigieren" and a note in
  // the section. The server keeps a rejection only while it is the thing to fix.
  const ownRead = useConvexQuery(api.proposals.mine, () => ({ site: s.slug.value }))
  // Plans that did not go online (D104): the person's own, every one for an owner.
  const stoppedRead = useConvexQuery(api.entries.stoppedPlans, () => ({ site: s.slug.value }))
  // No time text while the model loads (D114): useTextOf and ownWhen wait for the site's zone.
  const textOf = useTextOf(() => ({ timeZone: s.schema.value?.timeZone, main: s.main.value }))
  const ownLine = (p: OwnRow) => textOf(p.msg, p.sentence)
  const ownWhen = (at: number) => { const zone = s.schema.value?.timeZone; return zone ? whenFull(at, zone, format) : '' }
  /** A proposal made in the Studio through a task of `key` (an agent's are on Changes). */
  const ofSection = (key: string) => (p: OwnRow) => p.via === 'ui' && !!p.task?.startsWith(`${key}.`)
  /** Own open proposals and rejections still to fix of section `key`. */
  function ownOf(key: string) {
    return { waiting: (ownRead.data.value?.open ?? []).filter(ofSection(key)), rejected: (ownRead.data.value?.rejected ?? []).filter(ofSection(key)) }
  }
  /** Entries the person asked to publish and that still wait: their drafts are not offered for sending again (R1). */
  const askedToPublish = computed(() => new Set((ownRead.data.value?.open ?? []).flatMap((p) => (p.op === 'publish' && p.entry ? [p.entry] : []))))
  /** The task a rejected proposal was made with, when the person still holds it. */
  const fixTask = (key: string, p: OwnRow) => (p.entry ? sections.value.find((x) => x.key === key)?.tasks.find((t) => taskRef(key, t) === p.task) : undefined)

  // "Wartet auf dich" waits for every source: it never says "nothing" before all have loaded. Unsaved input needs the
  // browser and the signed-in person.
  const auth = useConvexAuth()
  const mounted = ref(false)
  onMounted(() => { mounted.value = true })
  const ready = computed(() => mounted.value && !!auth.user.value?.id
    && (!sections.value.length || statusRead.data.value !== undefined)
    && (!shownBricks.value.length || shownRead.data.value !== undefined)
    && ownRead.data.value !== undefined
    && stoppedRead.data.value !== undefined
    && (!s.isManager.value || reviewRead.data.value !== undefined))
  /** A read failed before it had data: the state is unknown (an error after data keeps the last state). */
  const loadError = computed(() => [statusRead, shownRead, ownRead, stoppedRead, ...(s.isManager.value ? [reviewRead] : [])].some((q) => !!q.error?.value && q.data.value === undefined))
  const views = computed<Record<string, View>>(() => Object.fromEntries(sections.value.map((sec): [string, View] => {
    const held = heldOf(sec)
    // A status line that a line of a change already says ("Heute geschlossen" and "Heute geschlossen · Krankheit") is
    // not said twice.
    const said = sectionStatus(sec)
    const status = said && held.some((h) => h.text === said.text || h.text.startsWith(`${said.text} · `)) ? undefined : said
    const own = ownOf(sec.key)
    return [sec.key, {
      status,
      statusPending: statusRead.data.value === undefined && !loadError.value && canHaveLine(sec.brick),
      held,
      waiting: own.waiting,
      rejected: own.rejected,
      listing: listings.value[sec.key]!,
      rows: shownRead.data.value !== undefined ? 'ready' : loadError.value ? 'unknown' : 'loading',
      due: isDue(sec.key),
      split: sec.split,
    }]
  })))

  /** The areas that need doing, schema order: rows of "Wartet auf dich". */
  const dueKeys = computed(() => sections.value.filter((sec) => views.value[sec.key]!.due).map((sec) => sec.key))
  // A plan that did not go online stays until someone acts on it (publishes, plans again, removes the entry): no age cut.
  const waiting = computed(() => {
    const keyed = (list: readonly OwnRow[] | undefined) => (list ?? []).flatMap((p) => {
      const sec = sections.value.find((x) => ofSection(x.key)(p))
      return sec ? [{ key: sec.key, p }] : []
    })
    return waitingOf({
      manager: s.isManager.value,
      review: reviewRead.data.value,
      rejected: keyed(ownRead.data.value?.rejected).map((r) => ({ ...r, fix: fixTask(r.key, r.p) })),
      unsaved: localRows.value,
      stopped: stoppedRead.data.value,
      due: dueKeys.value,
    })
  })
  /** The drafts line (row 6): per area on Today, in its order, the drafts and unpublished changes TodayDrafts lists. */
  const drafts = computed(() => sections.value.flatMap((sec) => {
    const rows = todayDrafts(entriesOf(sec.key), askedToPublish.value, s.isManager.value)
    return rows.length ? [{ key: sec.key, rows }] : []
  }))

  return {
    isTimed, withTasks, shownBricks, shownRead, entriesOf, singleOf,
    sections, views, listings, rowTarget, showExpired, expand, timing,
    statusRead, stateOf, isDue, sectionStatus, reviewRead,
    ownRead, ownOf, ownLine, ownWhen, fixTask, askedToPublish,
    openable, createTaskOf, localRows,
    waiting, dueKeys, drafts, ready, loadError,
  }
}
