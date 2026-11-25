// The reach of the weekly reminder (SPEC 10): which content it can mail about, and to whom. The reminder itself
// (reminders.ts) and "Meine Seiten" (sites.mine, whether the reminder switch shows) read this one rule.
import { repeatsOf } from './periods'
import type { Brick, Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'

/** Who the reminder mails about a brick: owners, and staff who hold one of the tasks that fix it (SPEC 2.7). */
export const isReminded = (member: Pick<Doc<'memberships'>, 'role' | 'grants'>, refs: readonly string[]) => member.role === 'owner' || refs.some((ref) => member.grants.includes(ref))

export interface ReminderBrick {
  key: string
  brick: Brick
  /** The tasks whose holders are mailed: every task of the brick. */
  refs: string[]
}

/**
 * The site's live bricks the reminder can mail about: bricks with a `status`, whose due line is mailed (lib/status.ts).
 * A brick with `repeats` has its own reminder (rule 8, `remind`).
 */
export const reminderBricks = (schema: Schema): ReminderBrick[] => Object.entries(schema.bricks).flatMap(([key, brick]) => {
  if (brick.retired) return []
  return brick.status ? [{ key, brick, refs: (brick.tasks ?? []).map((t) => `${key}.${t.id}`) }] : []
})

/**
 * The task lists whose holders some reminder can mail about this site: a brick's status line (`reminderBricks`), and a
 * brick with `repeats` and `remind` (rule 8, its period tasks). "Meine Seiten" shows the switch to these people only.
 */
export const reminderReach = (schema: Schema): string[][] => [
  ...reminderBricks(schema).map((b) => b.refs),
  ...Object.entries(schema.bricks).flatMap(([key, brick]) => (!brick.retired && repeatsOf(brick)?.remind ? [(brick.tasks ?? []).filter((t) => t.kind === 'period').map((t) => `${key}.${t.id}`)] : [])),
]
