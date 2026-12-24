// A plan that did not go online (D103) in words: one line with the title, one with the cause. Today's "waits for you"
// row and the mail to the planner and the owners (D104) say the same, from the catalog's `stopped.*`.
import type { Label } from '@lupinum/ginko'
import { ConvexError } from 'convex/values'
import { labelOf as labelIn, type Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { knownSiteOrigin, mailAvailable, queueMail, type Mail } from '../mail'
import type { StopReason } from '../schema'
import { rootOf } from './content'
import { historyText, msg, type HistoryMsg } from './history'
import { memberOf } from './access'
import { localeOfUser, t } from './i18n'
import { rightsOf } from './policy'

/** Quotes around a field's label, as each language writes them; another language gets the English ones. */
const QUOTES: Record<string, [string, string]> = { de: ['„', '“'], en: ['“', '”'], es: ['“', '”'], fr: ['« ', ' »'] }

/** The labels of the failing fields, each in quotes, per language: “Title”, “Date”. */
function quotedFields(schema: Schema, brickKey: string, paths: string[]): { fields: Label; count: number } {
  const fields = schema.bricks[brickKey]?.fields ?? {}
  const main = schema.locales[0]!
  const roots = [...new Set(paths.map(rootOf))].filter((r) => Object.hasOwn(fields, r))
  const shown = Object.fromEntries(schema.locales.map((l) => {
    const [open, close] = QUOTES[l] ?? QUOTES.en!
    return [l, roots.map((r) => `${open}${labelIn(fields[r]!.label, l, main)}${close}`).join(', ')]
  }))
  return { fields: shown, count: roots.length }
}

/**
 * The cause as a sentence of its own (`stopped.cause.*`) or as the end of "… because" (`stopped.because.*`). An error of
 * the run itself says what to do next, which differs for a planned draft and a dated change.
 */
function causeOf(schema: Schema, brickKey: string, reason: StopReason, form: 'cause' | 'because', of: 'plan' | 'change'): HistoryMsg {
  if (reason.code === 'link') return msg(`stopped.${form}.link`, { href: reason.href })
  if (reason.code === 'invalid' && reason.cause) return msg(`stopped.${form}.refused`, { why: reason.cause })
  if (reason.code === 'invalid') return msg(`stopped.${form}.invalid`, quotedFields(schema, brickKey, reason.fields))
  if (reason.code === 'failed') return msg(`stopped.${form}.${of === 'plan' ? 'failed' : 'changeFailed'}`)
  return msg(`stopped.${form}.late`)
}

/**
 * The stop of a due change whose write threw (`roots`: its fields). A refusal (`fail`: a ConvexError with a catalog key,
 * a budget the site reached since) is `invalid` with that message as its cause (G5); anything else, a ConvexError
 * without a key included, is an error of the run: `failed` (H2).
 */
export function writeStop(error: unknown, roots: string[]): StopReason {
  if (!(error instanceof ConvexError)) return { code: 'failed' }
  const { key, params } = (error.data ?? {}) as { key?: unknown; params?: Record<string, string | number> }
  if (typeof key !== 'string') return { code: 'failed' }
  return { code: 'invalid', fields: roots, cause: params === undefined ? { key } : { key, params } }
}

/** What a log line may say of an error: its code or its class only, since its message can hold an address or a title. */
export function errorKind(error: unknown): string {
  if (error instanceof ConvexError) return String((error.data as { code?: unknown } | null)?.code)
  return error instanceof Error ? error.constructor.name : typeof error
}

/** A stopped entry, with its title as the history names it (entries `labelOf`). */
type Stopped = Pick<Doc<'entries'>, 'brick'> & { stopped: NonNullable<Doc<'entries'>['stopped']>; title: string }

/** Today's row: `“{title}” did not go online`, and the cause as its second line. */
export function stoppedLines(schema: Schema, entry: Stopped): { title: HistoryMsg; cause: HistoryMsg } {
  return {
    title: msg('stopped.title', { title: entry.title }),
    cause: stopCause(schema, entry.brick, entry.stopped.reason),
  }
}

/** Why a plan stopped, as its own sentence: the cause line of Today's row, and the notice of the entry's editor (R15). */
export const stopCause = (schema: Schema, brickKey: string, reason: StopReason) => causeOf(schema, brickKey, reason, 'cause', 'plan')

/** A dated change that did not take effect on its day (D127), with its entry's title and the first minute of its day. */
type StoppedChange = { brick: string; title: string; day: number; fields: string[]; reason: StopReason }

/** Today's row of a stopped dated change: `“{title}”: the change from {day} did not take effect`, and the cause. */
export function stoppedChangeLines(schema: Schema, change: StoppedChange): { title: HistoryMsg; cause: HistoryMsg } {
  return { title: msg('stopped.changeTitle', { title: change.title, day: change.day }), cause: causeOf(schema, change.brick, change.reason, 'cause', 'change') }
}

/** The cause of a stop as the end of "… because", for a history line. */
export const stoppedBecause = (schema: Schema, brickKey: string, reason: StopReason) => causeOf(schema, brickKey, reason, 'because', 'change')

/**
 * Tells the planner and the people whose request the plan answered (F2), while they are members of the site, and the
 * owners that a plan stopped, each in their language, with a link that opens the entry. A reader who may publish the
 * entry is asked to fix and publish it; one who needs a yes, to correct it and send it again; one who may not change it
 * gets no step (B4). Without mail set up, Today's row is the only sign.
 */
export async function mailStopped(ctx: MutationCtx, site: Doc<'sites'>, entry: Stopped & Pick<Doc<'entries'>, '_id'>) {
  const schema = site.schema as Schema
  const because = causeOf(schema, entry.brick, entry.stopped.reason, 'because', 'plan')
  await mailOwnersAnd(ctx, site, [entry.stopped.by, ...await askersOfPlan(ctx, site, entry._id)], entry, 'publish', (locale, may) => ({
    subject: historyText(msg('mail.stopped.subject', { title: entry.title }), locale, schema),
    text: historyText(may === 'alone'
      ? msg('mail.stopped.text', { at: entry.stopped.at, because })
      : msg('mail.stopped.asked', { title: entry.title, at: entry.stopped.at, because, fix: may === 'withYes' ? 'yes' : 'no' }), locale, schema),
  }))
}

/** A mutation runs at most a second (Convex's limit): its writes fall within that time after the plan's change. */
const MUTATION_SPAN = 1_000

/**
 * The authors of the requests a person who may decide answered with a plan of the entry (F2: `answerPublishRequests`):
 * every plan since the entry was last online (its last 'publish' change) or made. A plan moved to a new time answers
 * nothing new, so the askers of the first plan are still the people waiting for it.
 */
async function askersOfPlan(ctx: MutationCtx, site: Doc<'sites'>, entry: Doc<'entries'>['_id']): Promise<string[]> {
  const askers = new Set<string>()
  for await (const step of ctx.db.query('changes').withIndex('by_entry', (q) => q.eq('entry', entry)).order('desc')) {
    if (step.kind === 'publish') break
    if (step.kind !== 'schedule') continue
    // They were marked applied in the plan's own write, so within that mutation.
    const answered = await ctx.db.query('proposals').withIndex('by_site_status_decided', (q) => q.eq('site', site._id).eq('status', 'applied').gte('decidedAt', step.at).lte('decidedAt', step.at + MUTATION_SPAN)).take(100)
    for (const p of answered) if (p.change === step._id) askers.add(p.author)
  }
  return [...askers]
}

/** `mailStopped` for a dated change that did not take effect (D127): to the person who made it and the owners. */
export async function mailStoppedChange(ctx: MutationCtx, site: Doc<'sites'>, entry: Pick<Doc<'entries'>, '_id' | 'brick'>, by: string | undefined, change: StoppedChange) {
  const schema = site.schema as Schema
  const words = { title: change.title, day: change.day, fields: quotedFields(schema, change.brick, change.fields).fields, because: causeOf(schema, change.brick, change.reason, 'because', 'change') }
  await mailOwnersAnd(ctx, site, [by], entry, 'save', (locale, may) => ({
    subject: historyText(msg('mail.stoppedChange.subject', { title: change.title }), locale, schema),
    text: historyText(may === 'alone'
      ? msg('mail.stoppedChange.text', words)
      : msg('mail.stoppedChange.asked', { ...words, fix: may === 'withYes' ? 'yes' : 'no' }), locale, schema),
  }))
}

/**
 * Mails the owners and `others` (while members) in their language; `words` gets what the reader may do with the entry
 * through `op` now. A reader who may change it gets a button that opens the entry; one who may not, none. Without mail
 * set up, or without the Studio's address for the link, nobody gets one and Today's row is the sign.
 */
async function mailOwnersAnd(
  ctx: MutationCtx, site: Doc<'sites'>, others: (string | undefined)[], entry: Pick<Doc<'entries'>, '_id' | 'brick'>, op: 'publish' | 'save',
  words: (locale: string, may: 'alone' | 'withYes' | 'none') => { subject: string; text: string },
) {
  if (!mailAvailable()) return
  const origin = knownSiteOrigin()
  if (!origin) {
    console.warn(`Mail stopped ${entry._id} not sent: SITE_URL is not set.`)
    return
  }
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const path = `${origin}/s/${site.slug}/all/${entry.brick}/${entry._id}`
  const stored = await ctx.db.get(entry._id)
  // Every read and every text first, then the queue: a read that throws queues no mail at all, never some of them.
  const mails: Mail[] = []
  for (const member of members) {
    if (!member.email || (member.role !== 'owner' && !others.includes(member.user))) continue
    const reader = member.role === 'owner' ? undefined : await memberOf(ctx, site, { id: member.user })
    const may = reader === undefined ? 'alone' : reader ? await rightsOf(ctx, reader, op, entry.brick, stored ?? { state: 'draft' }) : 'none'
    const locale = await localeOfUser(ctx, member.user)
    const { subject, text } = words(locale, may)
    mails.push({
      to: member.email, subject, locale,
      parts: [{ hello: t(locale, 'mail.hello') }, { text }, ...(may === 'none' ? [] : [{ button: t(locale, 'mail.openEntry'), url: path }])],
    })
  }
  for (const mail of mails) await queueMail(ctx, 'stopped', mail)
}
