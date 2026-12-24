// A stored-form brick as a brick of the written form. The ready-made bricks ('@lupinum/ginko/patterns', the gastro
// preset) are made with it from the brick functions of 0.18, so each has exactly the stored names, limits and tasks
// its function has: a site that takes the pattern in place of the function call keeps its model. `defineSite` turns
// the result back into the same stored brick (test/patterns.test.ts proves it for every pattern).
//
// Where a brick lives and its address are not taken over: they are facts of the site file (`studio`, `entries`).
import type { StatusRuleName } from '../patterns/rules.ts'
import type { Brick, CollectionBrick, Fields, Label, SingleBrick, Task } from '../core/types.ts'
import type { Repeats } from '../core/periods.ts'
import { NEEDS_APPROVAL_GONE } from '../core/schema.ts'
import { DEF, type BrickDef, type CollectionDef, type CollectionStatusInput, type KeptTask, type SingleDef, type TaskInput } from './bricks.ts'

/** The written task for a stored task: its id, label, kind and fields are stated, so nothing is made up from a default. */
function taskOf(task: Task, collection: boolean): TaskInput {
  // A stored task of before may still say it; dropping it silently would let what waited for a yes go out (review R5).
  if (Object.hasOwn(task, 'needsApproval')) throw new Error(`defOf: the task “${task.id}”: ${NEEDS_APPROVAL_GONE}`)
  const more = 'prefill' in task && task.prefill ? { prefill: task.prefill } : {}
  if (task.kind === 'period') return { id: task.id, label: task.label, period: task.period, ...(task.fields ? { fields: task.fields } : {}), ...more }
  if (task.kind === 'remove') return { id: task.id, label: task.label, kind: 'remove', ...more }
  if (task.kind === 'create') return { id: task.id, label: task.label, kind: 'add', ...(task.fields ? { fields: task.fields } : {}), ...more }
  // The written form asks "which entry" before every edit of a collection; a stored task without `pick` would change.
  if (collection !== (task.pick === true)) throw new Error(`defOf: the edit task “${task.id}” ${collection ? 'of a collection has no `pick: true`' : 'of a single has `pick`'}.`)
  return { id: task.id, label: task.label, kind: 'edit', fields: task.fields, ...more, ...(task.when ? { when: task.when } : {}), ...(task.set ? { set: task.set } : {}) }
}

/** The brick `brick` in the written form. `item` is the word for one entry, for the standard tasks of a site that changes the brick with `extend`. */
export function defOf<const F extends Fields>(brick: SingleBrick<F>): SingleDef<F>
export function defOf<const F extends Fields>(brick: CollectionBrick<F> & { repeats: Repeats }, more?: { item?: Label }): CollectionDef<F> & { repeats: Repeats }
export function defOf<const F extends Fields>(brick: CollectionBrick<F>, more?: { item?: Label }): CollectionDef<F>
export function defOf(brick: Brick, more: { item?: Label } = {}): BrickDef {
  const common = {
    [DEF]: true as const,
    label: brick.label,
    ...(brick.describe !== undefined ? { describe: brick.describe } : {}),
    fields: brick.fields,
    ...(brick.body !== undefined ? { body: brick.body } : {}),
    ...(brick.preview !== undefined ? { preview: brick.preview } : {}),
    ...(brick.layout ? { layout: brick.layout } : {}),
    // A made brick's tasks keep plain names (`KeptTask`): the stored tasks were checked against these fields.
    ...(brick.tasks ? { tasks: brick.tasks.map((task) => taskOf(task, brick.kind === 'collection')) as KeptTask[] } : {}),
    ...(brick.timeline ? { timeline: brick.timeline } : {}),
  }
  if (brick.kind === 'single') {
    const status = brick.status
    // A stored rule name is one the pattern itself wrote; `checkSchema` checks it against the known rules.
    return { ...common, kind: 'single', ...(status ? { status: { rule: status.rule as StatusRuleName } } : {}) }
  }
  const { showUntil, status } = brick
  const line: CollectionStatusInput | undefined = !status ? undefined
    : 'next' in status ? { show: 'next', field: status.next }
    : 'count' in status ? { show: 'ending' }
    : 'missing' in status ? { show: 'missing', field: status.missing }
    : { show: 'newest', field: status.age }
  return {
    ...common,
    kind: 'collection',
    ...(more.item !== undefined ? { item: more.item } : {}),
    ...(brick.max !== undefined ? { max: brick.max } : {}),
    ...(brick.repeats ? { repeats: brick.repeats } : {}),
    order: brick.order,
    listing: brick.listing,
    ...(brick.tree ? { tree: brick.tree } : {}),
    ...(showUntil ? { showUntil } : {}),
    ...(brick.untranslated ? { untranslated: brick.untranslated } : {}),
    ...(brick.publishedOn ? { publishedOn: brick.publishedOn } : {}),
    ...(line ? { status: line } : {}),
  }
}
