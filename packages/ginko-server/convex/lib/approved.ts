// The mail "Ja zu deiner Änderung" (slice 4, B4): the asker hears that their request got a yes and was carried out.
import type { Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { knownSiteOrigin, mailAvailable, queueMail } from '../mail'
import { historyText, msg, type HistoryMsg } from './history'
import { localeOfUser, t } from './i18n'
import { namer } from './names'

/**
 * From when a carried-out request shows on the website: now, at a time (a plan), from a day (a dated change: the first
 * minute of its day, named without a clock), or `undefined` when the yes changed nothing the website shows (a draft, the
 * unpublished changes, the plan of a draft).
 */
export type Shows = 'now' | number | { day: number } | undefined

/**
 * Mails the asker of a request that got a yes, from the one place every yes goes through (`markApplied`): `approve`, and
 * a direct publish or plan by a person who may decide (F2). The asker is the author; an assistant's request is its key's
 * person's. Nobody is told of a yes they gave themselves.
 */
export async function mailApproved(ctx: MutationCtx, p: Doc<'proposals'>, by: string, shows: Shows) {
  if (by === p.author || !mailAvailable()) return
  const origin = knownSiteOrigin()
  const site = await ctx.db.get(p.site)
  if (!origin || !site || site.deleting) return
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const asker = members.find((m) => m.user === p.author)
  if (!asker?.email) return
  const schema = site.schema as Schema
  const locale = await localeOfUser(ctx, asker.user)
  // As the asker knows the person: the name they set, else their address on this site.
  const who = (await namer(ctx)(by)) ?? members.find((m) => m.user === by)?.email ?? t(locale, 'mail.digest.someone')
  const when = shows === undefined ? undefined
    : shows === 'now' ? t(locale, 'mail.approved.now')
    : typeof shows === 'number' ? historyText(msg('mail.approved.at', { at: shows }), locale, schema)
    : historyText(msg('mail.approved.day', { day: shows.day }), locale, schema)
  await queueMail(ctx, 'approved', {
    to: asker.email,
    subject: t(locale, 'mail.approved.subject', { site: site.name }),
    locale,
    parts: [
      { hello: t(locale, 'mail.hello') },
      { text: t(locale, 'mail.approved.text', { who, site: site.name, what: p.msg ? historyText(p.msg as HistoryMsg, locale, schema) : p.sentence }) },
      ...(when === undefined ? [] : [{ text: when }]),
      { button: t(locale, 'mail.approved.action'), url: `${origin}/s/${site.slug}/changes?filter=mine` },
    ],
  })
}
