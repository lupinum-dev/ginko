// Memberships of a site (SPEC 3, 2.7, 10). Owners and admins manage them; staff have no access here.
import { msg, type Schema, type SchemaChange } from '@lupinum/ginko/internal'
import { ConvexError, v } from 'convex/values'
import { components } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server'
import { actorFor, fail, kindOf, type Actor } from './lib/access'
import { labeler, namer, type Who } from './lib/names'
import { effectiveReview } from './lib/policy'

/** Emails are compared lowercased and trimmed everywhere (invites, admins, sign-up). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Convex env `GINKO_ADMIN_EMAILS`, comma-separated (SPEC 10). */
export function adminEmails(): string[] {
  return (process.env.GINKO_ADMIN_EMAILS ?? '').split(',').map(normalizeEmail).filter(Boolean)
}

/**
 * A release that drops a role some member or open invitation still holds is refused (D145): those people would hold
 * nothing, without anyone noticing. One line per dropped role, with how many hold it. devPush shows it as a warning.
 */
export async function droppedRolesInUse(ctx: QueryCtx, site: Doc<'sites'>, next: Schema): Promise<SchemaChange[]> {
  const kept = new Set(Object.keys(next.roles ?? {}))
  const dropped = Object.keys((site.schema as Schema).roles ?? {}).filter((key) => !kept.has(key))
  if (!dropped.length) return []
  const now = Date.now()
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const invites = (await ctx.db.query('invites').withIndex('by_site', (q) => q.eq('site', site._id)).collect())
    .filter((invite) => invite.acceptedAt === undefined && invite.expiresAt > now)
  return dropped.flatMap((role) => {
    const count = [...members, ...invites].filter((row) => row.role === role).length
    if (!count) return []
    const described = msg('diff.roleInUse', { role, count })
    const fix = msg('diff.fix.roleInUse')
    return [{ path: `roles.${role}`, kind: 'roleInUse', ...described, fix: fix.message, fixMsg: { key: fix.key } }]
  })
}

/** A role a person may be given: one of the model's roles (D145); `owner` is given by an invitation only. */
export function checkRole(schema: Schema, role: string): string {
  if (!schema.roles || !Object.hasOwn(schema.roles, role)) fail('INVALID', 'errors.roleNotFound', { role }, { role })
  return role
}

/** Owners and admins only; a staff member gets FORBIDDEN. */
async function managerOf(ctx: QueryCtx, siteSlug: string): Promise<Actor> {
  const actor = await actorFor(ctx, siteSlug)
  if (actor.role === 'staff') fail('FORBIDDEN', 'errors.onlyOwnersAdminsManageMembers')
  return actor
}

/** An unknown or foreign membership id is NOT_FOUND, as for entries. */
async function memberOf(ctx: QueryCtx, actor: Actor, id: string): Promise<Doc<'memberships'>> {
  const normalized = ctx.db.normalizeId('memberships', id)
  const member = normalized ? await ctx.db.get(normalized) : null
  if (!member || member.site !== actor.site._id) fail('NOT_FOUND', 'errors.memberNotFound')
  return member
}

async function ownersOf(ctx: QueryCtx | MutationCtx, site: Id<'sites'>) {
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site)).collect()
  return members.filter((m) => m.role === 'owner')
}

/**
 * The team page: members, open invites, whether the platform's support has access (`support`), and the site's live
 * push keys. Push keys belong to the site and outlive their maker, so each names who made it (`by`) and, while that
 * person is on the team, their membership (`member`). `assistants`: each member's live AI keys (never the hash), with
 * whether their changes wait for a yes, so an owner can see and switch them from the person's panel.
 */
export const list = query({
  args: { site: v.string() },
  handler: async (ctx, args) => {
    const actor = await managerOf(ctx, args.site)
    const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', actor.site._id)).collect()
    const invites = await ctx.db.query('invites').withIndex('by_site', (q) => q.eq('site', actor.site._id)).collect()
    const pushKeys = await ctx.db.query('pushKeys').withIndex('by_site', (q) => q.eq('site', actor.site._id)).collect()
    const memberOfUser = new Map(members.map((m) => [m.user as string, m._id]))
    const names = await labeler(ctx, actor)
    const nameOf = namer(ctx)
    // Platform admins (the agency's support) pass every check on every site but have no membership: the page says so.
    const support = (await ctx.db.query('admins').first()) !== null
    // Keys made with `release:bootstrapKey` come from the platform's operators.
    const by = async (createdBy: string): Promise<Who> => (createdBy === 'bootstrap' ? { kind: 'platform' } : names.who(createdBy))
    return {
      // `you`: the caller's own row, by user id (an email can differ from the account's), so the page offers no self-removal.
      // `name`: the name the person gave themselves (account.setName), null until then.
      members: await Promise.all(members.map(async (m) => ({
        id: m._id, email: m.email ?? null, name: (await nameOf(m.user)) ?? null, role: kindOf(m.role), roleKey: m.role === 'owner' ? null : m.role, you: m.user === actor.user.id,
        assistants: (await ctx.db.query('agentKeys').withIndex('by_site_user', (q) => q.eq('site', actor.site._id).eq('user', m.user)).collect())
          .filter((k) => !k.revokedAt)
          .map((k) => ({ id: k._id, label: k.label, review: effectiveReview(k, actor.site), createdAt: k.createdAt, lastUsedAt: k.lastUsedAt ?? null })),
      }))),
      invites: invites
        .filter((i) => i.acceptedAt === undefined)
        .map((i) => ({ id: i._id, email: i.email, role: kindOf(i.role), roleKey: i.role === 'owner' ? null : i.role, expiresAt: i.expiresAt })),
      support,
      keys: await Promise.all(
        pushKeys
          .filter((k) => k.revokedAt === undefined)
          .map(async (k) => ({
            id: k._id,
            label: k.label,
            scopes: k.scopes,
            by: await by(k.createdBy),
            member: memberOfUser.get(k.createdBy) ?? null,
            createdAt: k._creationTime,
            lastUsedAt: k.lastUsedAt ?? null,
          })),
      ),
    }
  },
})

/** Gives a staff member another role of the site file. Owners and admins only; an owner keeps every right. */
export const setRole = mutation({
  args: { site: v.string(), member: v.string(), role: v.string() },
  handler: async (ctx, args) => {
    const actor = await managerOf(ctx, args.site)
    const member = await memberOf(ctx, actor, args.member)
    if (member.role === 'owner') fail('INVALID', 'errors.ownersHaveAllRights')
    const role = checkRole(actor.site.schema as Schema, args.role)
    await ctx.db.patch(member._id, { role })
    return { member: member._id, role }
  },
})

export const remove = mutation({
  args: { site: v.string(), member: v.string() },
  handler: async (ctx, args) => {
    const actor = await managerOf(ctx, args.site)
    const member = await memberOf(ctx, actor, args.member)
    if (member.role === 'owner' && (await ownersOf(ctx, actor.site._id)).length <= 1) {
      fail('INVALID', 'errors.lastOwnerCannotBeRemoved')
    }
    await ctx.db.delete(member._id)
    // Their agent keys of this site end with the membership: a new invitation does not bring them back.
    for (const key of await ctx.db.query('agentKeys').withIndex('by_site_user', (q) => q.eq('site', actor.site._id).eq('user', member.user)).collect()) {
      if (!key.revokedAt) await ctx.db.patch(key._id, { revokedAt: Date.now() })
    }
    return { member: member._id }
  },
})

/** Admin bootstrap (SPEC 10): the first sign-in with an address from GINKO_ADMIN_EMAILS makes an admin. */
export const bootstrapAdmin = internalMutation({
  args: { user: v.string(), email: v.string() },
  handler: async (ctx, args) => {
    if (!adminEmails().includes(normalizeEmail(args.email))) return
    const existing = await ctx.db.query('admins').withIndex('by_user', (q) => q.eq('user', args.user)).unique()
    if (!existing) await ctx.db.insert('admins', { user: args.user })
  },
})

/** An admin's address as their account has it now; null when the account is gone. */
async function adminEmail(ctx: QueryCtx, user: string): Promise<string | null> {
  const row = await ctx.runQuery(components.betterAuth.adapter.findOne, { model: 'user', where: [{ field: 'id', value: user }] })
  return typeof row?.email === 'string' ? normalizeEmail(row.email) : null
}

/**
 * The platform admins, for operators (`npx convex run members:admins`). `listed`: the address is in GINKO_ADMIN_EMAILS,
 * so a sign-in makes this person an admin again.
 */
export const admins = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ user: string; email: string | null; listed: boolean }[]> => {
    const listed = adminEmails()
    const rows = await ctx.db.query('admins').collect()
    return await Promise.all(rows.map(async ({ user }) => {
      const email = await adminEmail(ctx, user)
      return { user, email, listed: email !== null && listed.includes(email) }
    }))
  },
})

/**
 * Takes the platform rights of an admin away, for operators (`npx convex run members:removeAdmin '{"user":"<id>"}'`):
 * their next call is refused, also with an open session. Refused while the address is in GINKO_ADMIN_EMAILS, because
 * the next sign-in would bring the right back. Memberships and keys stay (README, "Remove an admin").
 */
export const removeAdmin = internalMutation({
  args: { user: v.string() },
  handler: async (ctx, args): Promise<{ user: string; email: string | null }> => {
    const row = await ctx.db.query('admins').withIndex('by_user', (q) => q.eq('user', args.user)).unique()
    if (!row) throw new ConvexError({ code: 'NOT_FOUND', message: 'No admin has this user id. `members:admins` lists them.' })
    const email = await adminEmail(ctx, args.user)
    if (email !== null && adminEmails().includes(email)) {
      throw new ConvexError({ code: 'INVALID', message: `${email} is still in GINKO_ADMIN_EMAILS, so the next sign-in would make this person an admin again. Take it out there first.` })
    }
    await ctx.db.delete(row._id)
    return { user: args.user, email }
  },
})
