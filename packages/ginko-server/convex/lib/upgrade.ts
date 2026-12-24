// The one-time upgrade release (checkpoint 6, temporary: internals/migrations.md, "A stored model without a format
// number"). A site whose stored model has no format number becomes a site of this platform by its first release, in the
// release's transaction: the stored model is read the new way (core planUpgrade), lists become rows, every collection
// entry gets its name, every staff member and open invitation their role. What cannot be converted refuses the release
// and is named. Delete this file and its two calls in release.ts together with core/upgrade.ts.
import { beforeFormats, msg as coreMsg, planUpgrade, type Json, type OldPerson, type Schema, type SchemaChange, type UpgradePlan } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { datedOf } from './dated'
import { namer } from './names'
import { pendingOf } from './pending'

export interface Upgrade {
  plan: UpgradePlan
  /** Members and invitations whose stored rights list goes, each with the role it gets (unchanged when none). */
  people: { row: Doc<'memberships'> | Doc<'invites'>; role?: string }[]
}

/**
 * The people of a site as the upgrade reads them: every member, and every invitation that can still be accepted (an
 * accepted or expired one is not read again; its rights list just goes). `who` as the Team page names them.
 */
export async function oldPeople(ctx: QueryCtx, site: Doc<'sites'>, now: number) {
  const members = await ctx.db.query('memberships').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const invites = await ctx.db.query('invites').withIndex('by_site', (q) => q.eq('site', site._id)).collect()
  const keys = (await ctx.db.query('agentKeys').withIndex('by_site_user', (q) => q.eq('site', site._id)).collect()).filter((k) => !k.revokedAt)
  const nameOf = namer(ctx)
  const people: (OldPerson & { row: Doc<'memberships'> | Doc<'invites'>; open: boolean })[] = []
  for (const m of members) {
    people.push({ row: m, open: true, id: m._id, who: (await nameOf(m.user)) ?? m.email ?? m.user, role: m.role, grants: m.grants, keys: keys.filter((k) => k.user === m.user).length })
  }
  for (const i of invites) people.push({ row: i, open: i.acceptedAt === undefined && i.expiresAt > now, id: i._id, who: i.email, role: i.role, grants: i.grants, keys: 0 })
  return people
}

/** The upgrade of this release, or undefined for a site whose stored model has a format number (every release after). */
export async function upgradeOf(ctx: MutationCtx, site: Doc<'sites'>, next: Schema, read: () => Promise<Doc<'entries'>[]>): Promise<Upgrade | undefined> {
  if (!beforeFormats(site.schema)) return undefined
  const entries = await read()
  const people = await oldPeople(ctx, site, Date.now())
  const plan = planUpgrade(site.schema as Record<string, unknown>, next, entries.map((e) => ({ id: e._id, brick: e.brick, data: e.data as Record<string, Json>, ...(e.name === undefined ? {} : { name: e.name }) })), people.filter((p) => p.open))
  plan.refused.push(...await heldLists(ctx, site, plan, entries))
  return { plan, people: people.map((p) => ({ row: p.row, ...(plan.roles.has(p.id) ? { role: plan.roles.get(p.id)!.role } : {}) })) }
}

/**
 * A list that becomes rows must not wait anywhere in its old shape: an unpublished change (one row per entry, `pendingOf`),
 * a dated change or an open request would write it back into the rows field later (and be refused there, with nobody
 * knowing why). Such a field refuses the upgrade.
 */
async function heldLists(ctx: MutationCtx, site: Doc<'sites'>, plan: UpgradePlan, entries: Doc<'entries'>[]): Promise<SchemaChange[]> {
  const refused: SchemaChange[] = []
  const open = await ctx.db.query('proposals').withIndex('by_site_status', (q) => q.eq('site', site._id).eq('status', 'open')).collect()
  for (const { brick, field } of plan.rows) {
    let count = 0
    for (const e of entries.filter((x) => x.brick === brick)) {
      const pending = await pendingOf(ctx, e._id)
      if (pending && Object.hasOwn(pending.fields, field)) count++
      count += (await datedOf(ctx, e._id)).filter((d) => Object.hasOwn(d.fields as object, field)).length
    }
    count += open.filter((p) => p.brick === brick && typeof p.after === 'object' && p.after !== null && Object.hasOwn(p.after as object, field)).length
    if (!count) continue
    const at = `${brick}.${field}`
    const fix = coreMsg('diff.fix.publishHeld')
    refused.push({ path: at, kind: 'upgradeRowsHeld', ...coreMsg('diff.upgradeRowsHeld', { at, count }), fix: fix.message, fixMsg: { key: fix.key } })
  }
  return refused
}

/** How many documents the upgrade writes besides the release's own: the named entries it does not update, and the people. */
export const upgradeDocuments = (upgrade: Upgrade, updated: ReadonlySet<string>) =>
  [...upgrade.plan.names.keys()].filter((id) => !updated.has(id)).length + upgrade.people.length

/** Step 8 of the upgrade release: the names, the roles, and every stored rights list unset. */
export async function writeUpgrade(ctx: MutationCtx, upgrade: Upgrade) {
  for (const [id, name] of upgrade.plan.names) await ctx.db.patch(id as Doc<'entries'>['_id'], { name, nameFixed: true })
  for (const { row, role } of upgrade.people) await ctx.db.patch(row._id, { grants: undefined, ...(role ? { role } : {}) })
}
