// Writes from the UI (UI.md 3.2). Every user action gets one opId; Convex resends the same request
// after a lost connection, and the server answers a repeated opId with the stored result. Success
// shows one honest message with Rückgängig; failures come back as OpError for the form to show.
import { api } from '#convex/api'
import { useI18n } from '#imports'
import { isConvexCallError, normalizeConvexError } from '@lupinum/better-convex-nuxt/errors'
import type { InjectionKey } from 'vue'
import type { Json } from '@lupinum/ginko'
import { occurrence, todayIn, type Place } from '@lupinum/ginko/internal'
import { dayWords, msToZoned, whenText, yearlyDay as yearlyDayIn } from '../utils/when'
import { periodDays } from '../utils/periods'
import { translationNote } from '../utils/content'
import { UploadError } from './useUpload'
import { messageOf, type Described } from '../utils/messageOf'
import type { Who } from '../utils/who'

/** A field issue as the server sends it (core `Issue`, the errors of an INVALID and the warnings of a save). */
export type FieldMessage = NonNullable<NonNullable<OpError['details']>['errors']>[number]

/** The warnings of a save or create: JSON from the server, in the shape of `OpError` errors. */
const warningsOf = (result: object): FieldMessage[] => {
  const value = 'warnings' in result ? result.warnings : undefined
  return Array.isArray(value) ? value : []
}

export interface OpError {
  code: string
  /** Empty for CANCELLED: nothing to show. */
  message: string
  /** The server's message key (`errors.periodTurned`), where one refusal code covers several cases. */
  key?: string
  details?: {
    errors?: { path: string; message: string; code: string; key?: string; params?: Described['params'] }[]
    conflicts?: string[]; rev?: number; data?: Record<string, Json>; deleted?: boolean
    /** A conflict: who made the newest change of each conflicting field. */
    by?: Record<string, Who>
    [key: string]: unknown
  }
}

/** A write the approval policy turned into a proposal: nothing was written, so it has no entry, rev or change (SPEC 17). */
export const isProposal = (result: unknown): result is { proposal: string; status: 'open' } =>
  !!result && typeof result === 'object' && typeof (result as { proposal?: unknown }).proposal === 'string'

/** The names of the files an undo or revert took out of the Files trash (the server lists them in `restoredFiles`). */
const restoredFilesOf = (result: unknown): unknown[] =>
  typeof result === 'object' && result !== null && 'restoredFiles' in result && Array.isArray(result.restoredFiles) ? result.restoredFiles : []

/**
 * What a failed call means for the person. A server error (`fail()` in ginko-server) keeps its code and details,
 * and its text in the Studio's language (messageOf). A call that a cancel or a closed sheet stopped has an empty
 * message: the person's own action stopped it, so nothing is shown. A sign-out meanwhile says so, and an
 * UploadError keeps its text. Anything else (a timeout, "Unknown Convex error") gets a generic text, or `fallback`
 * where the generic one ("Deine Eingaben sind noch da") does not fit, such as a list that failed to load; the
 * technical one goes to the console for us.
 */
export function opErrorOf(error: unknown, fallback?: string): OpError {
  const { t } = useI18n()
  if (error instanceof UploadError) return { code: 'UPLOAD', message: error.message }
  const e = normalizeConvexError(error)
  if (e.kind === 'server' && e.code) {
    // The server's error object is Ginko's own contract; Convex hands it over as it was thrown.
    const data: Described & Pick<OpError, 'details'> = e.data && typeof e.data === 'object' ? e.data : {}
    return { code: e.code, message: messageOf({ ...data, message: e.message }), ...(data.key ? { key: data.key } : {}), details: data.details }
  }
  if (isConvexCallError(error, 'CANCELLED')) return { code: 'CANCELLED', message: '' }
  if (isConvexCallError(error, 'IDENTITY_CHANGED')) return { code: 'IDENTITY_CHANGED', message: t('errors.signedOut') }
  console.error(error)
  return { code: e.code ?? 'UNKNOWN', message: fallback ?? t('problem.generic') }
}

/** The server refused a call because nobody is signed in: the session ended on the server (signed out everywhere,
 *  revoked) while this browser still holds its token, so the auth state alone still says signed in. */
export function isSignInRequired(error: unknown): boolean {
  // No error is no sign-out; normalizing nothing would log an "unclassified error" on every page in development.
  if (error === undefined || error === null) return false
  const e = normalizeConvexError(error)
  return e.kind === 'server' && typeof e.data === 'object' && e.data !== null && 'key' in e.data && e.data.key === 'errors.signInRequired'
}

/** The server refused the site to this person: removed from the team, an unknown site, or a site being deleted.
 *  Decided by the code, not the text; a refusal for a missing sign-in is isSignInRequired. */
export function isNoAccess(error: unknown): boolean {
  if (error === undefined || error === null) return false
  const e = normalizeConvexError(error)
  return e.kind === 'server' && e.code === 'FORBIDDEN' && !isSignInRequired(error)
}

/**
 * Undo, remove and restore run from the message at the bottom, after the sheet that saved is gone.
 * A mutation belongs to the component that created it and is cancelled with it, so these three are
 * created once in app.vue (provideLastingOps) and live as long as the app.
 */
const LASTING = Symbol('ginko:lasting-ops') as InjectionKey<ReturnType<typeof lastingOps>>
function lastingOps() {
  return {
    remove: useConvexMutation(api.entries.remove),
    restore: useConvexMutation(api.entries.restore),
    undo: useConvexMutation(api.entries.undo),
    publish: useConvexMutation(api.entries.publish),
    unpublish: useConvexMutation(api.entries.unpublish),
    discard: useConvexMutation(api.entries.discard),
    move: useConvexMutation(api.entries.move),
    place: useConvexMutation(api.navigation.move),
    setHeading: useConvexMutation(api.navigation.heading),
  }
}
export function provideLastingOps() {
  provide(LASTING, lastingOps())
}

export function useOps(site: Ref<string> | ComputedRef<string>) {
  const { show } = useToast()
  // Read once in setup; `t`, `format` and `locale` follow the language later, so the handlers below may use them after an await.
  const { t, format, locale: language } = useI18n()
  const save = useConvexMutation(api.entries.save)
  const create = useConvexMutation(api.entries.create)
  const savePeriod = useConvexMutation(api.entries.savePeriod)
  const revert = useConvexMutation(api.entries.revert)
  const purge = useConvexMutation(api.entries.purge)
  const cancelDated = useConvexMutation(api.datedChanges.cancel)
  const moveDated = useConvexMutation(api.datedChanges.setDay)
  const lasting = inject(LASTING)
  if (!lasting) throw new Error('provideLastingOps() is missing in app.vue')
  const { remove, restore, undo, publish, unpublish, discard, move, place: moveInTree, setHeading: headingInTree } = lasting
  /** Nothing was written: say so and offer no Undo. The server does not name the approver, so neither does the message. */

  const opId = () => crypto.randomUUID()

  /** What the other languages show after a save, create or publish (the server's `translation`); `main` is the site's main locale. */
  const noteOf = (notes: Parameters<typeof translationNote>[0], main: string) => translationNote(notes, t, language.value, main)
  /** "Samstag, 17. Oktober": the day a dated change or a week planned ahead starts on. */
  const dayText = (day: string) => dayWords(day, format)
  /** "1. Juni": a day of a change that comes back every year, without its year. */
  const yearlyDay = (day: string) => yearlyDayIn(day, format)
  /** A change for one day (`from` = `until`) names that day, or "heute" in the site's zone (L13). */
  const oneDay = (from: string, timeZone: string | undefined) => timeZone !== undefined && from === todayIn(timeZone)
  /** A write that became a request (SPEC 17); `from`: it is a change for that day, which the message names (E5). */
  const sentForApproval = (from?: string, until?: string, timeZone?: string) => show(
    from === undefined ? t('changes.sent')
    : until === undefined ? t('dated.sentFrom', { day: dayText(from) })
    : until !== from ? t('dated.sentFromUntil', { day: dayText(from), until: dayText(until) })
    : oneDay(from, timeZone) ? t('dated.sentToday') : t('dated.sentOn', { day: dayText(from) }),
  )
  /**
   * When a write shows on the website: "in about a minute", or the day the server names, so nobody takes it for live
   * now: `from` for a dated change (D125).
   */
  const liveText = (result: unknown) => {
    const from = typeof result === 'object' && result !== null && 'from' in result ? result.from : undefined
    return typeof from === 'string' ? t('ops.liveFrom', { date: dayText(from) }) : t('ops.liveHint')
  }

  /** `text` and a sentence per picture that came back from the Files trash with the old version. */
  const withRestored = (text: string, result: unknown) =>
    [text, ...restoredFilesOf(result).map((name) => t('ops.pictureBackFromTrash', { name: String(name) }))].join(' ')

  async function undoChange(change: string, task?: string) {
    try {
      const result = await undo.mutate({ site: site.value, opId: opId(), task, change })
      if (isProposal(result)) return sentForApproval()
      show(withRestored(t('ops.undone'), result))
    } catch (error) {
      // One message, the server's: it says why (saved again since, removed, fields restructured).
      show(opErrorOf(error).message, { tone: 'err' })
    }
  }

  /**
   * `draft`: the entry was never on the website, so the message does not mention it (SPEC 15); a live one says when it
   * leaves the website (not `liveHint`, which next to "trash" reads as if it came back). True when the entry is gone;
   * false when the removal went to approval.
   */
  async function removeEntry(entry: string, lifeRev: number, task?: string, label = t('ops.removed'), draft = false) {
    const result = await remove.mutate({ site: site.value, opId: opId(), task, entry, lifeRev })
    if (isProposal(result)) { sentForApproval(); return false }
    show(draft ? label : `${label} ${t('ops.removedLiveHint')}`, { action: { label: t('ops.undo'), run: async () => { await restoreEntry(entry, result.lifeRev, task, t('ops.restored'), draft) } } })
    return true
  }

  /**
   * True when the entry is back; false when the restore went to approval or failed (the message says which). The message
   * says what it came back as (the server's `state`, `publishAt`); `draft` (a caller's own `label`) says only that label.
   * `timeZone` words the day of a plan.
   */
  async function restoreEntry(entry: string, lifeRev: number, task?: string, label = t('ops.restored'), draft = false, timeZone = 'Europe/Vienna') {
    try {
      const result = await restore.mutate({ site: site.value, opId: opId(), task, entry, lifeRev })
      if (isProposal(result)) { sentForApproval(); return false }
      const text = result.publishAt !== null && result.publishAt !== undefined ? t('ops.restoredPlanned', { day: dayText(msToZoned(result.publishAt, timeZone).slice(0, 10)) })
        : result.state === 'draft' ? t('ops.restoredDraft') : t('ops.restoredLive')
      show(draft ? label : text, { action: { label: t('ops.undo'), run: async () => { await removeEntry(entry, result.lifeRev, task, t('ops.removed'), draft) } } })
      return true
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
      return false
    }
  }

  /**
   * `at` absent: online now, and the message says what the other languages show (`main`: the site's main locale).
   * Undo takes it back to a draft (SPEC 15). `timeZone` words the scheduled time.
   */
  async function publishEntry(entry: string, lifeRev: number, opts: { at?: number; rev?: number; task?: string; timeZone: string; main: string }) {
    const result = await publish.mutate({ site: site.value, opId: opId(), task: opts.task, entry, lifeRev, at: opts.at, rev: opts.rev })
    if (isProposal(result)) { sentForApproval(); return result }
    const text = opts.at === undefined
      ? [t('ops.published'), t('ops.liveHint'), noteOf(result.translation, opts.main)].filter(Boolean).join(' ')
      : t('ops.scheduled', { time: whenText(opts.at, opts.timeZone, format) })
    const back = { task: opts.task, timeZone: opts.timeZone, wasLive: opts.at === undefined, at: opts.at, main: opts.main }
    show(text, { action: { label: t('ops.undo'), run: async () => { await unpublishEntry(entry, result.lifeRev, back).catch((e) => show(opErrorOf(e).message, { tone: 'err' })) } } })
    return result
  }

  /**
   * Puts a live entry's unpublished changes online, now or, with `from`, as a dated change of that day (D125); `rev`
   * is the version the person saw. One done now is undone from the history; a dated one is cancelled or moved in the
   * editor's notice of it (D131), so the message offers no Rückgängig.
   */
  async function publishChanges(entry: string, lifeRev: number, rev: number, opts: { from?: string; task?: string; main: string }) {
    const result = await publish.mutate({ site: site.value, opId: opId(), task: opts.task, entry, lifeRev, rev, ...(opts.from === undefined ? {} : { from: opts.from }) })
    if (isProposal(result)) { sentForApproval(opts.from); return result }
    show(opts.from === undefined
      ? [t('ops.changesPublished'), t('ops.liveHint'), noteOf(result.translation, opts.main)].filter(Boolean).join(' ')
      : t('ops.changesScheduled', { time: dayText(opts.from) }))
    return result
  }

  /**
   * A change waiting for a later day (D131): `cancel` takes it out (the entry stays as it is, nothing goes offline),
   * `setDay` moves it to another day (a stopped one starts again). Throw OpError for the notice to show.
   * `said`: what the toast says: a waiting or today-only one that holds is taken back, a longer one
   * that holds is ended now; `null` for none (the pick sheet shows the result itself, round Q-12).
   */
  async function cancelChange(change: string, task?: string, said: 'taken' | 'ended' | null = 'taken') {
    try {
      await cancelDated.mutate({ site: site.value, opId: opId(), task, change })
      if (said) show(t(`dated.${said}`))
    } catch (error) {
      throw opErrorOf(error)
    }
  }
  /** `until`: the new last day of an exception (slice 3). */
  /** `yearly`: the days count for every year, so the message names them without a year, as the notice does (round N6). */
  async function moveChange(change: string, from: string, task?: string, until?: string, yearly?: boolean) {
    try {
      await moveDated.mutate({ site: site.value, opId: opId(), task, change, from, ...(until === undefined ? {} : { until }) })
      show(until === undefined ? t('dated.moved', { day: dayText(from) })
        : yearly ? t('dated.movedYearly', { day: yearlyDay(from), until: yearlyDay(until) })
        : t('dated.movedUntil', { day: dayText(from), until: dayText(until) }))
    } catch (error) {
      throw opErrorOf(error)
    }
  }

  /** Verwerfen: the unpublished changes go, the website keeps its version. Not undoable, so the editor asks first. */
  async function discardChanges(entry: string, rev: number, task?: string) {
    const result = await discard.mutate({ site: site.value, opId: opId(), task, entry, rev })
    show(t('ops.changesDiscarded'))
    return result
  }

  /** A live entry goes back to being a draft; a scheduled draft (`wasLive: false`, its time in `at`) loses its time. `main` as for publishEntry (its undo). */
  async function unpublishEntry(entry: string, lifeRev: number, opts: { task?: string; timeZone: string; wasLive: boolean; at?: number; main: string }) {
    const result = await unpublish.mutate({ site: site.value, opId: opId(), task: opts.task, entry, lifeRev })
    if (isProposal(result)) { sentForApproval(); return result }
    const text = opts.wasLive ? t('ops.unpublished') : t('ops.scheduleCleared')
    // Undo restores what was: live again, or the old time while it is still ahead.
    const at = !opts.wasLive && opts.at !== undefined && opts.at > Date.now() ? opts.at : undefined
    show(text, { action: { label: t('ops.undo'), run: async () => { await publishEntry(entry, result.lifeRev, { task: opts.task, timeZone: opts.timeZone, at, main: opts.main }).catch((e) => show(opErrorOf(e).message, { tone: 'err' })) } } })
    return result
  }

  /** Moves one entry one place up or down in its list; false when it failed (the list then stays as it is). */
  async function moveEntry(entry: string, direction: 'up' | 'down') {
    try {
      await move.mutate({ site: site.value, opId: opId(), entry, direction })
      return true
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
      return false
    }
  }

  /**
   * Moves a page of a navigation tree (with its subpages) to `place`; `baseRev` is the page's revision the tree showed.
   * `message` says where it landed; `undo` (when given) puts it back. Quiet without a message. True when it moved.
   */
  async function placeEntry(entry: string, baseRev: number, place: Place, opts: { message?: string; undo?: () => Promise<unknown> } = {}) {
    try {
      const result = await moveInTree.mutate({ site: site.value, opId: opId(), entry, baseRev, place })
      const undo = opts.undo
      if (opts.message && (result as { moved?: boolean }).moved) show(opts.message, undo ? { action: { label: t('ops.undo'), run: async () => { await undo() } } } : {})
      return true
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
      return false
    }
  }

  /**
   * Starts, renames or (empty `text`) removes a section or tab heading on a top-level page (navigation.heading);
   * `message` is shown on success. True when it is done.
   */
  async function setHeading(entry: string, baseRev: number, field: 'section' | 'tab', locale: string, text: string, message: string) {
    try {
      await headingInTree.mutate({ site: site.value, opId: opId(), entry, baseRev, field, locale, text })
      show(message)
      return true
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
      return false
    }
  }

  /** Deletes a removed entry for good (owners and admins). It cannot be undone, so the message offers no Rückgängig. True when it is gone. */
  async function purgeEntry(entry: string, lifeRev: number, title: string) {
    try {
      await purge.mutate({ site: site.value, opId: opId(), entry, lifeRev })
      show(t('ops.purged', { title }))
      return true
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
      return false
    }
  }

  /** Goes back to the version after `change` as a normal save (UI.md 10.5); undo works like for any save. */
  async function revertEntry(entry: string, change: string, task?: string) {
    try {
      const result = await revert.mutate({ site: site.value, opId: opId(), task, entry, change })
      if (isProposal(result)) sentForApproval()
      else if (!('change' in result)) show(t('changes.alreadyThere'))
      else {
        const made = result.change
        show(withRestored(`${t('changes.reverted')} ${liveText(result)}`, result), { action: { label: t('ops.undo'), run: () => undoChange(made, task) } })
      }
    } catch (error) {
      show(opErrorOf(error).message, { tone: 'err' })
    }
  }

  return {
    opId,
    liveText,
    revertEntry,
    moveEntry,
    placeEntry,
    setHeading,
    publishChanges,
    cancelChange,
    moveChange,
    dayText,
    discardChanges,
    /**
     * Saves changed root fields. Throws OpError; on success shows the message with Rückgängig. The message also says
     * what the other languages show now (the server's `translation`), named from the site's `main` locale.
     */
    /**
     * `until` (with `from`): the last day of an exception (slice 3); `change`: the exception a save edits (its end and
     * values; its start stays). `timeZone`: the site's, so a change for today alone says "heute".
     */
    async saveEntry(args: { entry: string; baseRev: number; fields: Record<string, Json | null>; task?: string; locale?: string; confirm?: string[]; op: string; draft?: boolean; main: string; publish?: true; from?: string; until?: string; change?: string; yearly?: true; name?: string; timeZone?: string }) {
      try {
        const result = await save.mutate({
          site: site.value, opId: args.op, task: args.task, entry: args.entry, baseRev: args.baseRev, fields: args.fields, locale: args.locale, confirm: args.confirm, publish: args.publish,
          ...(args.from === undefined ? {} : { from: args.from }), ...(args.until === undefined ? {} : { until: args.until }), ...(args.change === undefined ? {} : { change: args.change }),
          ...(args.yearly ? { yearly: args.yearly } : {}), ...(args.name === undefined ? {} : { name: args.name }),
        })
        // A change that comes back every year (slice 4) names its days without a year, and from when it shows.
        const yearlyDays = args.yearly && args.from !== undefined && args.until !== undefined ? { day: yearlyDay(args.from), until: yearlyDay(args.until) } : undefined
        // One day is named once ("am 24. Dez.", round N8).
        const yearlyOne = args.from === args.until ? 'On' : ''
        // A change that needs a yes writes nothing yet (SPEC 17): say so instead of "Saved".
        if (isProposal(result)) {
          if (yearlyDays) show(t(`dated.sentYearly${yearlyOne}`, yearlyDays))
          else sentForApproval(args.from, args.until, args.timeZone)
          return { proposal: result.proposal }
        }
        const change = 'change' in result ? result.change : undefined
        // A change for a later day (D125): the day it starts on. It is cancelled or moved in the editor's notice of it,
        // not undone from the history, so no Rückgängig. The message says "saved" only when the server answers that a
        // change waits for that day (E6): an answer without `dated` wrote nothing, and `dated: null` emptied that day.
        if (args.from !== undefined) {
          if (!('dated' in result)) return { proposal: undefined, rev: result.rev, unchanged: true as const }
          const today = args.timeZone === undefined ? args.from : todayIn(args.timeZone)
          const first = yearlyDays && occurrence({ from: args.from, until: args.until, yearly: true }, today)
          // `first` carries its year when the next time starts in another calendar year than today (round N8, F9).
          const firstText = (day: string) => dayWords(day, format, today)
          const days = first && yearlyDays ? (first.from <= today ? t(`dated.liveYearly${yearlyOne}Today`, yearlyDays) : t(`dated.liveYearly${yearlyOne}`, { ...yearlyDays, first: firstText(first.from) }))
            : args.until === undefined ? liveText({ from: args.from })
            : args.until !== args.from ? t('dated.liveFromUntil', { date: dayText(args.from), until: dayText(args.until) })
            : oneDay(args.from, args.timeZone) ? t('dated.liveToday') : t('dated.liveOn', { date: dayText(args.from) })
          show(result.dated === null ? t('dated.taken') : `${t('ops.saved')} ${days}`)
          return { proposal: undefined, rev: result.rev }
        }
        // A live entry keeps the save unpublished unless `publish`: the message says so, and there is nothing to undo on the website.
        if ('pending' in result) {
          show(result.pending ? t('ops.changesSaved') : t('ops.savedLikeLive'))
          return { proposal: undefined, rev: result.rev }
        }
        // A5: the person changed a planned draft and may not publish alone, so its plan waits for a yes again.
        if ('planWaits' in result && result.planWaits !== undefined) {
          show(t('ops.planWaitsAgain', { day: whenText(result.planWaits, args.timeZone ?? 'UTC', format) }))
          return { proposal: undefined, rev: result.rev, warnings: warningsOf(result) }
        }
        // A draft is not on the website, so the message does not promise it (SPEC 15).
        const text = args.draft ? t('ops.draftSaved') : [args.publish ? t('ops.published') : t('ops.saved'), liveText(result), noteOf('translation' in result ? result.translation : undefined, args.main)].filter(Boolean).join(' ')
        show(text, change ? { action: { label: t('ops.undo'), run: () => undoChange(change, args.task) } } : {})
        return { proposal: undefined, rev: result.rev, warnings: warningsOf(result) }
      } catch (error) {
        throw opErrorOf(error)
      }
    },
    /**
     * One press of a period task (`repeats`, rule 3): the server finds or makes the period's entry and puts it online, or
     * makes a request. The message names the week by its days. `seen`: the entry the sheet showed and its rev, or null.
     */
    async savePeriod(args: { task: string; period: string; end: string; fields: Record<string, Json | null>; seen: { entry: string; rev: number; lifeRev: number } | null; op: string; timeZone?: string }) {
      try {
        const result = await savePeriod.mutate({ site: site.value, opId: args.op, task: args.task, period: args.period, fields: args.fields, seen: args.seen })
        const days = { days: periodDays({ start: args.period, end: args.end }, language.value, args.timeZone === undefined ? args.period : todayIn(args.timeZone)) }
        if (isProposal(result)) {
          show(t('period.sent', days))
          // A press that made its week waits as that draft and a request to publish it (A2c).
          return { proposal: result.proposal, entry: 'entry' in result ? (result.entry as string) : undefined, rev: 'rev' in result ? (result.rev as number) : undefined }
        }
        // A press on a planned draft week: the plan waits for a yes again, as the person's request (A5).
        if ('planWaits' in result && result.planWaits !== undefined) show(t('ops.planWaitsAgain', { day: whenText(result.planWaits, args.timeZone ?? 'UTC', format) }))
        // A press on a draft week whose request waits saves the draft only (F1): the request stays as it was sent.
        else show('saved' in result ? t('ops.saved') : t('period.published', days))
        return { proposal: undefined, entry: 'entry' in result ? (result.entry as string) : undefined, rev: 'rev' in result ? (result.rev as number) : undefined }
      } catch (error) {
        throw opErrorOf(error)
      }
    },
    /** `removeTask` is the brick's remove task (staff need it to undo the creation). `main` as for saveEntry. */
    async createEntry(args: { brick: string; data: Record<string, Json>; task?: string; removeTask?: string; op: string; label?: string; publish?: { at?: number }; timeZone?: string; main: string }) {
      try {
        const result = await create.mutate({ site: site.value, opId: args.op, task: args.task, brick: args.brick, data: args.data, publish: args.publish })
        if (isProposal(result)) {
          sentForApproval()
          // An add that waits for a yes is a draft and a request to publish it (A2b): the form goes on with that draft.
          return { proposal: result.proposal, entry: 'entry' in result ? (result.entry as string) : undefined, rev: 'rev' in result ? (result.rev as number) : undefined }
        }
        // A new entry is a draft unless asked to publish (SPEC 15); the message says which.
        const lead = args.publish ? t('ops.published') : args.label ?? t('ops.created')
        const text = result.state === 'live' ? [lead, liveText(result), noteOf(result.translation, args.main)].filter(Boolean).join(' ')
          : result.publishAt !== undefined ? t('ops.scheduledGoesLive', { date: whenText(result.publishAt, args.timeZone ?? 'Europe/Vienna', format) })
          : t('ops.draftCreated')
        // A new entry starts at lifeRev 1; undo removes it (a draft or a scheduled one was never on the website).
        show(text, { action: { label: t('ops.undo'), run: async () => { await removeEntry(result.entry, 1, args.removeTask, t('ops.removed'), result.state !== 'live').catch((e) => show(opErrorOf(e).message, { tone: 'err' })) } } })
        return { proposal: undefined, entry: result.entry, rev: result.rev, warnings: warningsOf(result) }
      } catch (error) {
        throw opErrorOf(error)
      }
    },
    /** `title` names the entry in the message, so the person sees which one went. True when it is removed; false on failure or when the removal went to approval. */
    async removeEntry(entry: string, lifeRev: number, task?: string, title?: string, draft = false) {
      try {
        return await removeEntry(entry, lifeRev, task, title ? t('ops.removedNamed', { title }) : t('ops.removed'), draft)
      } catch (error) {
        show(opErrorOf(error).message, { tone: 'err' })
        return false
      }
    },
    restoreEntry,
    purgeEntry,
    undoChange,
    publishEntry,
    unpublishEntry,
  }
}
