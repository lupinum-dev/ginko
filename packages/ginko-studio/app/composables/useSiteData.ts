// The open site: schema, settings, the caller's role and the tasks it holds (sites.meta), plus what the caller may do. Every page
// under /s/[site] reads this one query. It carries no entries: each page reads the ones it shows (entries.list, get,
// single, titles, ofBricks), so a save elsewhere does not send the whole site again.
import { api } from '#convex/api'
import type { Brick } from '@lupinum/ginko'
import { ordered, type Schema, type StatusInput } from '@lupinum/ginko/internal'
import { useToday } from '@lupinum/ginko-editor'
import { taskRef, type Data, type StoredTranslation, type Task } from '../utils/content'
import type { StoredMsg } from '../utils/textOf'

/** An entry as an editor reads it (server lib/list.ts editorEntry). */
export interface Entry {
  _id: string
  /** The id a bundle names it by (D162): `<brick>/<name>`, a single's brick key, the Convex id while it has no name. */
  bundleId: string
  brick: string
  kind: 'single' | 'item'
  order: number
  data: Data
  rev: number
  fieldRevs: Record<string, number>
  lifeRev: number
  prints: Record<string, Record<string, string>>
  /** Drafts (SPEC 15): absent means live; `publishAt` is set on a scheduled draft. */
  state?: 'draft' | 'live'
  publishAt?: number
  /** Someone removed it (it is in the trash); a form open on it keeps the input (N1). */
  deleted?: boolean
  /** Per foreign language, its translation state as the website shows it (entries.get and entries.single only; none for drafts). */
  translation?: Record<string, StoredTranslation>
  /** The person created it through a create task, so staff may change it with that task (entries.get, and the drafts entries.ofBricks lists). */
  own?: boolean
  /** The create task through which this person may remove it, an own draft that was never online (entries.get; slice 4, R2). */
  removeWith?: string
  /** When a draft was made (entries.ofBricks lists it for drafts only). */
  since?: number
  /**
   * A live entry's unpublished changes (save without publishing): `data` and `prints` already show them. Since when,
   * the last save, the changed fields, and `own` when the person saved last.
   */
  pending?: { since: number; at: number; fields: string[]; own?: boolean }
  /** Its changes for a later day, waiting or stopped (D124; the input of `statusOf`); their values are in datedChanges.list. */
  changes?: StatusInput['changes']
  /**
   * A plan that did not go online (D103): when and why, without who planned it. entries.get and entries.single add the
   * cause as a catalog message, which the editor words (R15).
   */
  stopped?: NonNullable<StatusInput['stopped']> & { cause?: StoredMsg }
  /** Its requests that wait (entries.get and entries.single, server lib/list.ts rowRequest): who asked only for an approver and the asker. */
  requests?: StatusInput['requests']
  /**
   * Its changes with an end that hold today (entries.ofBricks, slice 6): the days of their time of today, the name, the
   * values, and `lift` when the person may lift one (`task`: the task the cancel sends, for staff).
   */
  holding?: { id: string; from: string; until: string; yearly?: true; name?: string; values: Data; lift?: { task?: string } }[]
}

export async function useSiteData() {
  const route = useRoute()
  const slug = computed(() => String(route.params.site))
  const query = useConvexQuery(api.sites.meta, () => ({ site: slug.value }))
  await query

  const schema = computed(() => query.data.value?.site.schema as Schema | undefined)
  const role = computed(() => query.data.value?.role)
  const held = computed(() => new Set(query.data.value?.held ?? []))
  /** The held tasks the role puts under withYes: they make a request instead of writing (server lib/policy.ts `waits`). */
  const withYes = computed(() => new Set(query.data.value?.withYes ?? []))
  const main = computed(() => schema.value?.locales[0] ?? 'de')
  // The site's day, '' while the model loads (D114): a day in another zone would be wrong, and nothing has ended on ''.
  const zoned = useToday(() => schema.value?.timeZone ?? 'UTC')
  const today = computed(() => (schema.value ? zoned.value : ''))

  /** owner and admin may do everything; staff only the tasks their role holds (SPEC 2.7). */
  const may = (brick: string, task: Task) => role.value === 'owner' || role.value === 'admin' || held.value.has(taskRef(brick, task))
  /** The task waits for a yes when this person does it (owners and admins hold none under withYes). */
  const needsYes = (brick: string, task: Task) => withYes.value.has(taskRef(brick, task))
  const isManager = computed(() => role.value === 'owner' || role.value === 'admin')
  /** A person with a role: its key, its label (null when the site file lost it), and the owners who say yes, by name. */
  const roleKey = computed(() => query.data.value?.roleKey ?? null)
  const roleLabel = computed(() => query.data.value?.roleLabel ?? null)
  const ownerNames = computed(() => query.data.value?.ownerNames ?? [])

  /** Live bricks in schema order. */
  const bricks = computed(() => ordered(schema.value?.bricks ?? {}).filter(([, b]) => !b.retired) as [string, Brick][])

  return { slug, query, site: computed(() => query.data.value?.site), schema, role, roleKey, roleLabel, ownerNames, held, withYes, main, today, may, needsYes, isManager, bricks }
}
