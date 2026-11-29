// One entry as a row shows it (design V2 5.13 part 1, checkpoint 4 slice 1): its badges and its first action, from the
// one status (`statusOf`, D113). Pure: it reads no clock and no store, so the list, the editor, Today and Changes read
// the same answer for the same entry.
import type { EntryStatus, Waiting } from '@lupinum/ginko/internal'
import { waitingKey } from './datedLines'
import { dayMonth, whenText, yearlyDay, type Words } from './when'

export interface RowBadge {
  /** Stable among the row's badges (Vue's `:key`): the state, or the kind and place of the waiting thing. */
  key: string
  text: string
  /** The Badge variant: a state is always a word, the tint only supports it. */
  tone: 'success' | 'soft' | 'info' | 'warning'
}

/**
 * The first action of a row (R5, R6). `open` is a link to the editor with `?do=`, where the editor opens the panel or
 * focuses the button; `review` links to the Review page; `withdraw` takes the asker's request back in the row.
 * `needed`: the row waits for a person (a border button); otherwise it is a choice (a plain button). A list has no end
 * action (D144): Changes and Today offer it where a row is about that end.
 */
export type RowAction =
  | { kind: 'open'; do: 'publish' | 'day' | 'fix'; label: string; needed: boolean }
  | { kind: 'review'; label: string; needed: true }
  | { kind: 'withdraw'; request: string; label: string }

export interface RowViewer {
  /** An owner or admin: decides requests. */
  approver: boolean
  /** The site's time zone, for the time of a plan. */
  timeZone: string
  /** The site's day: a day of another year names its year (F9). */
  today: string
  /** The last day an ended entry was shown; absent when the row says only that it is over (a period, a date range). */
  endedOn?: string
  /** A week's entry (`repeats`): its title says the week, so no "Bis …" (D144). */
  repeats?: boolean
  /** The person may change the entry: publish, its day, fix a stop (F7, from `allAccess`). */
  canEdit?: boolean
}

type Kind = Waiting['kind']
/** The order of R5: the badges after the state, and the first one gives the action. */
const ORDER: readonly Kind[] = ['stopped', 'request', 'planned', 'unpublished', 'change', 'ends']

const ASKED = { save: 'site.status.changesAsked', publish: 'site.status.changesAsked', unpublish: 'site.status.unpublishAsked', remove: 'site.status.removeAsked', add: 'site.status.publishAsked' } as const

/**
 * The badges and the first action of a row: what visitors see, then one badge per waiting thing in the order of R5
 * (F6). A draft's own stop, plan or publish request stands in for "Entwurf"; a stop of one of its dated changes does
 * not (F5). A week's entry has no "Bis …". A change with an end reads like the heading of its notice in the editor,
 * without the values: its name (else "Änderungen"), "jedes Jahr" and no year for a yearly one.
 */
export function rowView(status: EntryStatus, viewer: RowViewer, { t, format }: Words): { badges: RowBadge[]; action?: RowAction } {
  const day = (d: string) => dayMonth(d, format, viewer.today)
  const when = (ms: number) => whenText(ms, viewer.timeZone, format, viewer.today)
  const waiting = ORDER.flatMap((kind) => status.waiting.filter((w) => w.kind === kind && (kind !== 'ends' || !viewer.repeats)))
  const textOf = (w: Waiting): Omit<RowBadge, 'key'> => {
    switch (w.kind) {
      case 'stopped': return { text: t(w.change ? 'site.status.changeStopped' : 'site.status.notPublished'), tone: 'warning' }
      case 'request':
        if (w.yesAt !== undefined) return { text: t('site.status.yesFor', { when: when(w.yesAt) }), tone: 'info' }
        return { text: t(status.now === 'draft' && w.op === 'publish' ? 'site.status.publishAsked' : ASKED[w.op]), tone: 'warning' }
      case 'planned': return { text: t('site.status.planned', { when: when(w.at) }), tone: 'info' }
      case 'unpublished': return { text: t('site.status.changes'), tone: 'warning' }
      case 'change': {
        if (w.until === undefined) return { text: t('site.status.changesFrom', { when: day(w.from) }), tone: 'info' }
        const days = (d: string) => (w.yearly ? yearlyDay(d, format) : day(d))
        const key = waitingKey({ from: w.from, until: w.until, ...(w.yearly ? { yearly: true } : {}) })
        return { text: t(`dated.days.${key}Named`, { name: w.name ?? t('site.status.changesName'), day: days(w.from), until: days(w.until) }), tone: 'info' }
      }
      case 'ends': return { text: t('site.status.endsOn', { date: day(w.on) }), tone: 'soft' }
    }
  }
  const own = status.now === 'draft'
    ? waiting.find((w) => (w.kind === 'stopped' && !w.change) || w.kind === 'planned' || (w.kind === 'request' && w.op === 'publish' && w.yesAt === undefined))
    : undefined
  const now: Omit<RowBadge, 'key'> = status.now === 'online' ? { text: t('site.status.online'), tone: 'success' }
    : status.now === 'ended' ? { text: viewer.endedOn ? t('site.status.expired', { date: day(viewer.endedOn) }) : t('site.status.ended'), tone: 'soft' }
      : own ? textOf(own) : { text: t('site.status.draft'), tone: 'soft' }
  const badges = [{ key: 'now', ...now }, ...waiting.filter((w) => w !== own).map((w, i) => ({ key: `${w.kind}-${i}`, ...textOf(w) }))]
  return { badges, ...actionOf(waiting[0], viewer, t) }
}

/**
 * The first action of R5, first match wins, and only one the person may use (F7). A plain online row or draft has
 * none: the row link is "Edit". A plan that came from a yes has no day to change in the editor (F2). An ended entry
 * has no action of its own: what else waits gives it (D144).
 */
function actionOf(first: Waiting | undefined, viewer: RowViewer, t: Words['t']): { action?: RowAction } {
  const open = (to: 'publish' | 'day' | 'fix', label: `site.action.${'fix' | 'day' | 'days' | 'publish'}`, needed = false) =>
    (viewer.canEdit ? { action: { kind: 'open' as const, do: to, label: t(label), needed } } : {})
  const review = () => (viewer.approver ? { action: { kind: 'review' as const, label: t('site.action.look'), needed: true as const } } : {})
  switch (first?.kind) {
    case 'stopped': return open('fix', 'site.action.fix', true)
    case 'request':
      // An approver always looks at a request, also their own (an owner's assistant asks in the owner's name); the Review
      // page keeps the way to take it back. A staff asker takes an open request back; another staff member learns that a
      // request waits, and nothing more (R3, R5).
      if (viewer.approver) return review()
      if (first.mine && first.id && first.yesAt === undefined) return { action: { kind: 'withdraw', request: first.id, label: t('site.action.withdraw') } }
      return {}
    case 'planned': return first.request ? review() : open('day', 'site.action.day')
    case 'unpublished': return open('publish', 'site.action.publish')
    // "Tage ändern" for a change with an end, as the editor's notice says (S4).
    case 'change': return open('day', first.until === undefined ? 'site.action.day' : 'site.action.days')
    default: return {}
  }
}
