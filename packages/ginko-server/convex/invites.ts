// Invitations (SPEC 10). A link carries a random token; only its sha256 is stored. Accepting needs
// a signed-in user with the invited email. Owners invite staff, admins invite owners and staff.
import { labelOf, roleSummary, sha256, type Label, type Schema } from '@lupinum/ginko/internal'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { internalQuery, mutation, query, type MutationCtx } from './_generated/server'
import { windowOf } from './bundle'
import { auth } from './auth'
import { actorFor, currentUser, fail, kindOf, type Actor } from './lib/access'
import { isEmail } from './lib/input'
import { DEFAULT_LOCALE, localeOfUser, t, type MessageKey } from './lib/i18n'
import { queueMail, siteOrigin } from './mail'
import { adminEmails, checkRole, normalizeEmail } from './members'

const DAY_MS = 24 * 60 * 60 * 1000
const INVITE_DAYS = 7
/** Invite mails per site and hour. A real team invites a handful of people; this bounds what a script or a stolen session sends through our mail domain. */
const INVITE_LIMIT = 20

/** 32 random bytes, base64url without padding. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Counts one invite mail in the site's current hour, or refuses the one over the limit. Platform admins onboard whole teams and are not counted. */
async function countInvite(ctx: MutationCtx, actor: Actor) {
  if (actor.role === 'admin') return
  const site = actor.site._id
  const hour = Math.floor(windowOf(Date.now()) / 60) * 60
  const row = await ctx.db.query('rateWindows').withIndex('by_site_kind_window', (q) => q.eq('site', site).eq('kind', 'invite').eq('window', hour)).unique()
  if (row && row.count >= INVITE_LIMIT) fail('RATE_LIMITED', 'errors.tooManyInvites', { max: INVITE_LIMIT })
  if (row) await ctx.db.patch(row._id, { count: row.count + 1 })
  else await ctx.db.insert('rateWindows', { site, kind: 'invite', window: hour, count: 1 })
}

/**
 * What a role may do alone and with an owner's yes (core `roleSummary`), as lines "Speisekarte: Preis ändern, Gericht
 * hinzufügen", one per area, in `locale` (else the site's main language).
 */
function summaryLines(schema: Schema, role: string, locale: string): { alone: string[]; withYes: string[] } {
  const main = schema.locales[0]!
  const line = (g: { label: Label; tasks: Label[] }) => `${labelOf(g.label, locale, main)}: ${g.tasks.map((task) => labelOf(task, locale, main)).join(', ')}`
  const { alone, withYes } = roleSummary(schema, role)
  return { alone: alone.map(line), withYes: withYes.map(line) }
}

/** The label of a stored role in `locale`; null for an owner or a key the model has no role for. */
function roleLabel(schema: Schema, role: string, locale: string): string | null {
  const def = role !== 'owner' && schema.roles && Object.hasOwn(schema.roles, role) ? schema.roles[role] : undefined
  return def ? labelOf(def.label, locale, schema.locales[0]!) : null
}

/** Owners invite staff only; admins may also invite owners (SPEC 2.7). */
function mayInvite(actor: Actor, role: string) {
  if (actor.role === 'staff') fail('FORBIDDEN', 'errors.mayNotInvite')
  if (role === 'owner' && actor.role !== 'admin') fail('FORBIDDEN', 'errors.onlyAdminInvitesOwners')
}

export const create = mutation({
  args: {
    site: v.string(),
    email: v.string(),
    /** `owner`, or the key of a role of the site file. */
    role: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    mayInvite(actor, args.role)
    const email = normalizeEmail(args.email)
    if (!isEmail(email)) fail('INVALID', 'errors.emailInvalid')
    const role = args.role === 'owner' ? 'owner' : checkRole(actor.site.schema as Schema, args.role)

    const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', actor.site._id)).collect()
    if (members.some((member) => member.email === email)) fail('INVALID', 'errors.alreadyOnTeam', { email })

    // A new invite replaces a pending one for the same address and site, so only the latest link works.
    const earlier = await ctx.db.query('invites').withIndex('by_email', (q) => q.eq('email', email)).collect()
    const pending = earlier.filter((invite) => invite.site === actor.site._id && invite.acceptedAt === undefined)
    // Replacing is revoking: an owner must not drop an admin's pending owner invite this way.
    for (const invite of pending) mayInvite(actor, invite.role)
    for (const invite of pending) await ctx.db.delete(invite._id)

    await countInvite(ctx, actor)
    const token = newToken()
    // The invitee has no setting yet: the invite mail and their first sign-in code use the inviter's language.
    const locale = await localeOfUser(ctx, actor.user.id)
    const id = await ctx.db.insert('invites', {
      site: actor.site._id,
      email,
      role,
      tokenHash: sha256(token),
      invitedBy: actor.user.id,
      expiresAt: Date.now() + INVITE_DAYS * DAY_MS,
      locale,
    })
    // The mail says who invites, to which website, with which rights, and how signing in works, so it does not read
    // like phishing (SPEC 10). The inviter is named by their proven address; without one, by the site.
    const inviter = actor.user.email ?? actor.site.name
    const summary = summaryLines(actor.site.schema as Schema, role, locale)
    const list = (heading: MessageKey, lines: string[]) => (lines.length ? [t(locale, heading), ...lines.map((line) => `- ${line}`)].join('\n') : null)
    const lists = [list('mail.invite.youAlone', summary.alone), list('mail.invite.youWithYes', summary.withYes)].filter((x) => x !== null)
    const rights = role === 'owner' ? t(locale, 'mail.invite.rightsOwner') : lists.length ? lists.join('\n\n') : t(locale, 'mail.invite.nothingYet')
    // The role's name stands first, in its own line; a role the model no longer has is not named.
    const label = role === 'owner' ? t(locale, 'mail.invite.ownerRole') : roleLabel(actor.site.schema as Schema, role, locale)
    const roleLine = label === null ? [] : [t(locale, 'mail.invite.yourRole', { role: label })]
    // Sending is checked in the same mutation: without a mail the invite is not created.
    await queueMail(ctx, 'invite', {
      to: email,
      subject: t(locale, 'mail.invite.subject', { site: actor.site.name, inviter }),
      locale,
      parts: [
        { hello: t(locale, 'mail.hello') },
        { text: t(locale, 'mail.invite.text', { site: actor.site.name, url: actor.site.url, inviter, rights: [...roleLine, rights].join('\n\n') }) },
        { button: t(locale, 'mail.invite.action'), url: `${siteOrigin()}/invite/${token}` },
        { text: t(locale, 'mail.invite.signIn') },
        { note: t(locale, 'mail.invite.note', { days: INVITE_DAYS }) },
      ],
    })
    return { invite: id }
  },
})

/**
 * What an open invite offers, for the page before accepting (UI.md 6): the site's name and address, the role, the
 * rights in `language` (else the invite's), and whether it is for the signed-in address. The page is public, as the
 * invitee is usually not signed in yet; only who holds the unguessable link can ask. A signed-out caller also gets the
 * invited address, so the sign-in page starts with it: the link went only to that mailbox, and accepting still needs
 * that address signed in. A signed-in caller never gets it.
 */
export const peek = query({
  args: { token: v.string(), language: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await auth.getUser(ctx)
    const invite = await ctx.db.query('invites').withIndex('by_tokenHash', (q) => q.eq('tokenHash', sha256(args.token))).unique()
    if (!invite || invite.acceptedAt !== undefined || invite.expiresAt <= Date.now()) return null
    const site = (await ctx.db.get(invite.site))!
    if (site.deleting) return null
    const language = args.language ?? invite.locale ?? DEFAULT_LOCALE
    const summary = invite.role === 'owner' ? { alone: [], withYes: [] } : summaryLines(site.schema as Schema, invite.role, language)
    return {
      site: site.name, url: site.url, role: kindOf(invite.role), roleLabel: roleLabel(site.schema as Schema, invite.role, language), summary,
      ...(user ? {} : { email: invite.email }),
      // Invites follow the email, so only a proven address counts (as in `currentUser`).
      forYou: !!user?.email && user.emailVerified && normalizeEmail(user.email) === invite.email,
    }
  },
})

/** Marks an invite used and makes the membership; shared by the link flow and the card on "Meine Seiten". */
async function claim(ctx: MutationCtx, user: { id: string }, invite: Doc<'invites'>) {
  await ctx.db.patch(invite._id, { acceptedAt: Date.now() })
  // The UI opens the site next, so the answer names it.
  const siteRow = (await ctx.db.get(invite.site))!
  // A site that is being deleted takes nobody new.
  if (siteRow.deleting) fail('NOT_FOUND', 'errors.inviteNotFound')
  const site = siteRow.slug
  const existing = await ctx.db
    .query('memberships')
    .withIndex('by_user_site', (q) => q.eq('user', user.id).eq('site', invite.site))
    .unique()
  if (existing) return { already: true, site }

  await ctx.db.insert('memberships', {
    site: invite.site,
    user: user.id,
    email: invite.email,
    role: invite.role,
  })
  return { already: false, site }
}

const isOpen = (invite: Doc<'invites'>) => invite.acceptedAt === undefined && invite.expiresAt > Date.now()

export const accept = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx)
    if (!user.email) fail('FORBIDDEN', 'errors.signInWithInvitedEmail')
    const invite = await ctx.db.query('invites').withIndex('by_tokenHash', (q) => q.eq('tokenHash', sha256(args.token))).unique()
    if (!invite || !isOpen(invite)) fail('NOT_FOUND', 'errors.inviteNotFound')
    // A wrong email is refused without using up the invite.
    if (normalizeEmail(user.email) !== invite.email) fail('FORBIDDEN', 'errors.inviteForOtherEmail')
    return claim(ctx, user, invite)
  },
})

/**
 * Open invites for the signed-in address, shown as cards on "Meine Seiten". Signing in proves the
 * address, so no link is needed. Only the person's own invites are returned. `roleLabel` is worded as in `peek`;
 * null for an owner or a role the site file no longer has.
 */
export const mine = query({
  args: { language: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx)
    if (!user.email) return []
    const invites = await ctx.db.query('invites').withIndex('by_email', (q) => q.eq('email', normalizeEmail(user.email!))).collect()
    const rows = []
    for (const invite of invites.filter(isOpen)) {
      const site = await ctx.db.get(invite.site)
      if (!site || site.deleting) continue
      const language = args.language ?? invite.locale ?? DEFAULT_LOCALE
      rows.push({ invite: invite._id, site: site.name, role: kindOf(invite.role), roleLabel: roleLabel(site.schema as Schema, invite.role, language), expiresAt: invite.expiresAt })
    }
    return rows
  },
})

export const acceptMine = mutation({
  args: { invite: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx)
    const id = ctx.db.normalizeId('invites', args.invite)
    const invite = id ? await ctx.db.get(id) : null
    // Another person's invite looks the same as a missing one: nothing leaks.
    if (!user.email || !invite || invite.acceptedAt !== undefined || normalizeEmail(user.email) !== invite.email) {
      fail('NOT_FOUND', 'errors.inviteNotFound')
    }
    if (invite.expiresAt <= Date.now()) fail('NOT_FOUND', 'errors.inviteExpired')
    return claim(ctx, user, invite)
  },
})

export const revoke = mutation({
  args: { site: v.string(), invite: v.string() },
  handler: async (ctx, args) => {
    const actor = await actorFor(ctx, args.site)
    const normalized = ctx.db.normalizeId('invites', args.invite)
    const invite = normalized ? await ctx.db.get(normalized) : null
    if (!invite || invite.site !== actor.site._id || invite.acceptedAt !== undefined) fail('NOT_FOUND', 'errors.inviteNotFound')
    mayInvite(actor, invite.role)
    await ctx.db.delete(invite._id)
    return { invite: invite._id }
  },
})

/** Sign-up gate for Better Auth (`beforeUserCreate`): only admin addresses and pending invitees may create an account. */
export const mayJoin = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args): Promise<boolean> => {
    const email = normalizeEmail(args.email)
    if (adminEmails().includes(email)) return true
    const invites = await ctx.db.query('invites').withIndex('by_email', (q) => q.eq('email', email)).collect()
    return invites.some((invite) => invite.acceptedAt === undefined && invite.expiresAt > Date.now())
  },
})
