// One entry as a row shows it (design V2 5.13 part 1, checkpoint 4 slice 1): its badges and its first action, from the
// one status (`statusOf`, D113). Pure: the list, Today and Changes read the same answer for the same entry.
import type { EntryStatus, Waiting } from '@lupinum/ginko/internal'
import { dayMonth, shortDay, whenText, type Words } from './when'

export interface RowBadge {
  text: string
  /** The Badge variant: a state is always a word, the tint only supports it. */
  tone: 'success' | 'soft' | 'info' | 'warning'
}

/**
 * The first action of a row (R5, R6). `open` is a link to the editor with `?do=`, where the editor opens the panel or
 * focuses the field; `review` links to the Review page; `withdraw` takes the asker's request back in the row.
 * `needed`: the row waits for a person (a border button); otherwise it is a choice (a plain button).
 */
export type RowAction =
  | { kind: 'open'; do: 'publish' | 'day' | 'end' | 'fix'; label: string; needed: boolean }
  | { kind: 'review'; label: string; needed: true }
  | { kind: 'withdraw'; request: string; label: string }

export interface RowViewer {
  /** An owner or admin: decides requests. */
  approver: boolean
  /** The site's time zone, for the time of a plan. */
  timeZone: string
  /** The last day an ended entry was shown; absent when the row says only that it is over (a period, a date range). */
  endedOn?: string
  /** The brick has an end field to change (`showUntil.field`); a period entry ends with its period and has none. */
  endField?: boolean
}

type Kind = Waiting['kind']
/** The order of R5: the first waiting thing of this order gives the first action and the second badge. */
const FIRST: readonly Kind[] = ['stopped', 'request', 'planned', 'unpublished', 'change', 'ends']

const ASKED = { save: 'site.status.changesAsked', publish: 'site.status.changesAsked', unpublish: 'site.status.unpublishAsked', remove: 'site.status.removeAsked', add: 'site.status.publishAsked' } as const

/**
 * The badges (at most two: what visitors see, then the first thing that waits) and the first action of a row. A draft's
 * own stop, plan or publish request is its first badge; an online or ended entry's first badge says that it is online or
 * since when it ended.
 */
export function rowView(status: EntryStatus, viewer: RowViewer, { t, format }: Words): { badges: RowBadge[]; action?: RowAction } {
  const first = FIRST.map((kind) => status.waiting.find((w) => w.kind === kind)).find((w) => w !== undefined)
  const badgeOf = (w: Waiting): RowBadge => {
    switch (w.kind) {
      case 'stopped': return w.change ? { text: t('site.status.changeStopped'), tone: 'warning' } : { text: t('site.status.notPublished'), tone: 'warning' }
      case 'request': return { text: t(status.now === 'draft' && w.op === 'publish' ? 'site.status.publishAsked' : ASKED[w.op]), tone: 'warning' }
      case 'planned': return { text: t('site.status.planned', { when: whenText(w.at, viewer.timeZone, format) }), tone: 'info' }
      case 'unpublished': return { text: t('site.status.changes'), tone: 'warning' }
      case 'change': return w.until
        ? { text: t('site.status.changesBetween', { from: dayMonth(w.from, format), until: dayMonth(w.until, format) }), tone: 'info' }
        : { text: t('site.status.changesFrom', { when: shortDay(w.from, format) }), tone: 'info' }
      case 'ends': return { text: t('site.status.endsOn', { date: dayMonth(w.on, format) }), tone: 'soft' }
    }
  }
  // A draft's stop, plan or publish request stands in for "Draft"; a change of a draft still shows beside it.
  const ownOfDraft = status.now === 'draft' && first && (first.kind === 'stopped' || first.kind === 'planned' || first.kind === 'request') ? first : undefined
  const now: RowBadge = status.now === 'online' ? { text: t('site.status.online'), tone: 'success' }
    : status.now === 'ended' ? { text: viewer.endedOn ? t('site.status.expired', { date: dayMonth(viewer.endedOn, format) }) : t('site.status.ended'), tone: 'soft' }
      : ownOfDraft ? badgeOf(ownOfDraft) : { text: t('site.status.draft'), tone: 'soft' }
  const second = ownOfDraft ? FIRST.map((kind) => status.waiting.find((w) => w.kind === kind && w !== ownOfDraft)).find((w) => w !== undefined) : first
  return { badges: second ? [now, badgeOf(second)] : [now], ...actionOf(status, first, viewer, t) }
}

/** The first action of R5, first match wins. A plain online row or draft has none: the row link is "Edit". */
function actionOf(status: EntryStatus, first: Waiting | undefined, viewer: RowViewer, t: Words['t']): { action?: RowAction } {
  const open = (to: 'publish' | 'day' | 'end' | 'fix', label: `site.action.${'fix' | 'day' | 'end' | 'publish'}`, needed = false) => ({ action: { kind: 'open' as const, do: to, label: t(label), needed } })
  if (first?.kind === 'stopped') return open('fix', 'site.action.fix', true)
  if (first?.kind === 'request') {
    if (viewer.approver) return { action: { kind: 'review', label: t('site.action.look'), needed: true } }
    // Another staff member learns that a request waits, and nothing more (R3).
    return first.mine ? { action: { kind: 'withdraw', request: first.id, label: t('site.action.withdraw') } } : {}
  }
  if (first?.kind === 'planned') return open('day', 'site.action.day')
  if (status.now === 'ended') return viewer.endField ? open('end', 'site.action.end') : {}
  if (first?.kind === 'unpublished') return open('publish', 'site.action.publish')
  if (first?.kind === 'change') return open('day', 'site.action.day')
  if (first?.kind === 'ends' && viewer.endField) return open('end', 'site.action.end')
  return {}
}
