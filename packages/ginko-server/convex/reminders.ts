// The weekly reminder (SPEC 10): the due status lines of the Today page (lib/status.ts) in the Studio's words go out in
// one mail per person and site, each brick once per person and week, on the day before the site's week starts (Sunday
// for Monday-first weeks), between 17:00 and 18:00 in the site's time zone. A brick with `repeats` (rule 8) is named in
// the same mail at its own day and hour (`remind`), once per person and period, while the coming period has no entry.
import { startOfWeek, type Json } from '@lupinum/ginko'
import { addDays, dayStartIn, weekInfo, labelOf, periodOf, runningPeriod, todayIn, workWeekOf, type Schema } from '@lupinum/ginko/internal'
import { v } from 'convex/values'
import { components } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { internalMutation, type MutationCtx } from './_generated/server'
import { localeOfUser, t } from './lib/i18n'
import { periodStartOf, repeatsOf } from './lib/periods'
import { isReminded, reminderBricks } from './lib/reminders'
import { requestWaits, statesWhy, statusText } from './lib/status'
import { mailAvailable, queueMail, siteOrigin } from './mail'

const REMIND_HOUR = 17

/** Hour of day (0 to 23) at `now` in `timeZone`. */
function hourIn(timeZone: string, now: Date): number {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).find((p) => p.type === 'hour')?.value
  return Number(hour)
}

/**
 * Whether the hour `at` is now in `timeZone`. On the day the clock skips it (02:00 to 03:00 in spring) the next hour counts
 * instead, so the reminder goes out one hour late rather than never.
 */
function isHour(timeZone: string, now: Date, at: number): boolean {
  const hour = hourIn(timeZone, now)
  return hour === at || (hour === (at + 1) % 24 && hourIn(timeZone, new Date(now.getTime() - 60 * 60 * 1000)) !== at)
}

/** Whether tomorrow is the first day of the site's week. */
const isDayBeforeWeekStart = (date: string, schema: Schema) => startOfWeek(addDays(date, 1), weekOfSite(schema)) === addDays(date, 1)

/** The site's week: every site states it (`checkSchema`). */
const weekOfSite = (schema: Schema) => weekInfo(schema.week)

/**
 * Hourly. Sends the reminders of every site whose 17:00 hour on the day before the week starts it is. `now` is for tests and the
 * live check; the cron passes nothing. `sent` counts mails. Sending twice is harmless: a `reminders` row per site,
 * brick, week and person stops it.
 */
export const sweep = internalMutation({
  args: { now: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ sent: number }> => {
    if (!mailAvailable()) return { sent: 0 }
    const now = new Date(args.now ?? Date.now())
    let sent = 0
    for (const site of await ctx.db.query('sites').collect()) {
      if (site.deleting) continue
      const schema = site.schema as Schema
      const today = todayIn(schema.timeZone, now)
      const hour = hourIn(schema.timeZone, now)
      const weekly = isDayBeforeWeekStart(today, schema) && hour === REMIND_HOUR
      const periods = periodsToRemind(schema, today, (at) => isHour(schema.timeZone, now, at))
      if (!weekly && !periods.length) continue
      sent += await remindSite(ctx, site, schema, today, now.getTime(), { weekly, periods })
    }
    return { sent }
  },
})

/**
 * Rule 8 of `repeats`: the bricks whose reminder is due at this hour, with the first day of the period it is about. Due
 * when the site's day is `daysBefore` days before the start of the coming calendar period and the hour is `at` (`isHourNow`).
 */
function periodsToRemind(schema: Schema, today: string, isHourNow: (at: number) => boolean): { key: string; start: string }[] {
  return Object.entries(schema.bricks).flatMap(([key, brick]) => {
    const repeats = brick.retired ? undefined : repeatsOf(brick)
    if (!repeats?.remind || !isHourNow(Number(repeats.remind.at.slice(0, 2)))) return []
    const start = addDays(periodOf(schema.week, today).start, 7)
    return addDays(today, repeats.remind.daysBefore) === start ? [{ key, start }] : []
  })
}

async function remindSite(ctx: MutationCtx, site: Doc<'sites'>, schema: Schema, today: string, at: number, when: { weekly: boolean; periods: { key: string; start: string }[] }): Promise<number> {
  // Tomorrow starts the coming week; asking from there keeps the rule right for any first day.
  const coming = addDays(today, 1)
  const info = weekOfSite(schema)
  const week = workWeekOf(coming, info)
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const bricks = when.weekly ? reminderBricks(schema) : []
  const rowCache = new Map<string, Doc<'entries'>[]>()
  const rowsOf = async (key: string) => {
    if (!rowCache.has(key)) rowCache.set(key, await ctx.db.query('entries').withIndex('by_site_brick_deleted', (q) => q.eq('site', site._id).eq('brick', key).eq('deletedAt', undefined)).collect())
    return rowCache.get(key)!
  }
  // Status lines are asked for the coming week's first day.
  const states = new Map((await statesWhy(ctx, site, bricks.map((b) => b.key), coming)).map((s) => [s.brick, s]))
  // What is due now, per brick: the words of its mail line in a reader's language, and the week its `reminders` row names.
  const due: { key: string; refs: string[]; week: string; /** The period the item is about, when the missing period is why it is due (a request for it can then stop the mail). */ period?: string; line: (locale: string) => string }[] = []
  for (const { key, start } of when.periods) {
    const brick = schema.bricks[key]!
    const repeats = repeatsOf(brick)!
    // Entered: an entry of that period that is online, or planned to go online by its start.
    const opens = dayStartIn(start, schema.timeZone)
    const rows = await rowsOf(key)
    if (rows.some((r) => periodStartOf(schema, repeats, r) === start && (r.state !== 'draft' || (r.publishAt !== undefined && r.publishAt <= opens)))) continue
    const refs = (brick.tasks ?? []).filter((task) => task.kind === 'period').map((task) => `${key}.${task.id}`)
    due.push({ key, refs, week: start, period: start, line: (locale) => t(locale, 'mail.weekly.item', { brick: labelOf(brick.label, locale, schema.locales[0]!), line: t(locale, 'mail.weekly.week') }) })
  }
  for (const { key, brick, refs } of bricks) {
    const label = (locale: string) => labelOf(brick.label, locale, schema.locales[0]!)
    const state = states.get(key)
    const line = state?.due && state.line ? state.line : undefined
    if (!line) continue
    // The line is about the coming day, which the Today page's words call "today"; the mail names it tomorrow.
    const words = (locale: string) => line.kind === 'rule' && line.rule === 'opening-hours' && 'unknown' in line.today ? t(locale, 'mail.weekly.hoursUnknown') : statusText(locale, schema, brick, line)
    const repeats = repeatsOf(brick)
    due.push({ key, refs, week, ...(repeats && state?.onlyPeriodMissing ? { period: runningPeriod(repeats, schema.week, coming).start } : {}), line: (locale) => t(locale, 'mail.weekly.item', { brick: label(locale), line: words(locale) }) })
  }
  if (!due.length) return 0
  let sent = 0
  // One mail per person and site (decision C): every due item they may fix (owners all, staff with a task that fixes
  // it, SPEC 2.7) that this week's mail has not named yet. A `reminders` row per brick keeps a rerun from repeating it.
  for (const member of members) {
    const items: typeof due = []
    for (const item of due) {
      if (!isReminded(member, schema, item.refs)) continue
      // As Today's line: not for the asker of a request for it that waits, nor for an owner while another person's waits.
      if (item.period && await requestWaits(ctx, site, schema, item.key, repeatsOf(schema.bricks[item.key]!)!, await rowsOf(item.key), item.period, member.role === 'owner' ? { decider: member.user } : { own: member.user })) continue
      const done = await ctx.db.query('reminders').withIndex('by_site_brick_week_user', (q) => q.eq('site', site._id).eq('brick', item.key).eq('week', item.week).eq('user', member.user)).first()
      if (!done) items.push(item)
    }
    if (!items.length) continue
    const to = await addressOf(ctx, member.user)
    if (!to) continue
    const locale = await localeOfUser(ctx, member.user)
    for (const item of items) await ctx.db.insert('reminders', { site: site._id, brick: item.key, week: item.week, user: member.user, at })
    await queueMail(ctx, 'reminder', {
      to,
      subject: t(locale, 'mail.weekly.subject', { site: site.name, count: items.length }),
      locale,
      parts: [
        { hello: t(locale, 'mail.hello') },
        { text: t(locale, 'mail.weekly.text', { site: site.name, items: items.map((item) => item.line(locale)).join('\n') }) },
        { button: t(locale, 'mail.weekly.action'), url: `${siteOrigin()}/s/${site.slug}` },
        { note: t(locale, 'mail.weekly.note', { settings: `${siteOrigin()}/?all` }) },
      ],
    })
    sent++
  }
  return sent
}

/** The verified address of a person who has not switched reminders off, else nothing. */
async function addressOf(ctx: MutationCtx, userId: string): Promise<string | undefined> {
  const settings = await ctx.db.query('userSettings').withIndex('by_user', (q) => q.eq('user', userId)).unique()
  if (settings?.remindByMail === false) return undefined
  const user = await ctx.runQuery(components.betterAuth.adapter.findOne, { model: 'user', where: [{ field: 'id', value: userId }] })
  return user?.emailVerified === true && typeof user.email === 'string' ? user.email : undefined
}
