import type { Brick, Task } from './types.ts'

/**
 * Whether a create task asks for `key`. With `task.fields`: only those fields. Without: every field of the brick. Never
 * the address (made from the title). The Studio's sheet and the agent door's tool both use this rule.
 */
export function createAsks(brick: Pick<Brick, 'fields'>, key: string, task?: Pick<Extract<Task, { kind: 'create' }>, 'fields'>): boolean {
  const field = Object.hasOwn(brick.fields, key) ? brick.fields[key] : undefined
  if (task?.fields && !task.fields.includes(key)) return false
  return !!field && field.type !== 'slug'
}
