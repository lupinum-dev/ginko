import { describe, expect, it } from 'vitest'
import restaurant from '../../../../sites/restaurant/ginko.config.ts'
import restaurantSchema from '../../../../contracts/restaurant/schema.json'
import industrieSchema from '../../../../contracts/industrie/schema.json'
import { createAsks, doneToday, serializeSchema, taskShape, type Schema, type Task, type TaskShape } from '../../src/core/index.ts'

describe('createAsks (what a create task asks)', () => {
  const dishes = serializeSchema(restaurant).bricks.menu!

  // Wrong behaviour caught: a create task with `fields` still asks for (and the assistant still offers) every field.
  it('asks only the listed fields; without a list, every field but the slug', () => {
    const asked = (task?: { fields?: readonly string[] }) => Object.keys(dishes.fields).filter((key) => createAsks(dishes, key, task as never))
    expect(asked({ fields: ['name', 'price', 'soldOut'] })).toEqual(['name', 'price', 'soldOut'])
    expect(asked({ fields: ['name'] })).toEqual(['name'])
    expect(asked()).toEqual(asked({}))
    expect(asked()).toEqual(['category', 'name', 'description', 'price', 'allergens', 'veg', 'onMenu', 'soldOut'])
  })
})

describe('taskShape (what a task form is)', () => {
  const tasksOf = (schema: Schema) => Object.entries(schema.bricks).flatMap(([brick, b]) => (b.tasks ?? []).map((task) => [`${brick}.${task.id}`, task] as const))
  const now: TaskShape = { time: 'now', dated: false, ends: false, yearly: false, name: false, onlyFixes: false }

  // Wrong behaviour caught: the sheet and the server read a task differently, e.g. the Studio offers a day, a name or the
  // yearly switch that the server then refuses, or a task that shows fields hides its values as if it only fixed some.
  it.each([
    ['restaurant', restaurantSchema, {
      'hours.closedToday': { time: 'today', dated: true, ends: true, yearly: false, name: true, onlyFixes: true },
      'hours.closure': { time: 'days', dated: true, ends: true, yearly: true, name: true, onlyFixes: true },
      'hours.season': { time: 'days', dated: true, ends: true, yearly: true, name: true, onlyFixes: false },
      'hours.newHours': { time: 'days', dated: true, ends: false, yearly: false, name: false, onlyFixes: false },
      'lunch.thisWeek': { ...now, time: 'period' },
      'lunch.nextWeek': { ...now, time: 'period' },
      'menu.soldOut': { time: 'today', dated: true, ends: true, yearly: false, name: false, onlyFixes: true },
      'menu.price': { time: 'days', dated: true, ends: false, yearly: false, name: false, onlyFixes: false },
      'menu.season': { time: 'days', dated: true, ends: true, yearly: true, name: true, onlyFixes: true },
      'menu.offer': { time: 'days', dated: true, ends: true, yearly: false, name: false, onlyFixes: false },
    }],
    ['industrie', industrieSchema, {
      'hours.closedToday': { time: 'today', dated: true, ends: true, yearly: false, name: true, onlyFixes: true },
    }],
  ] as const)('every task of the %s contract', (_name, schema, special: Record<string, TaskShape>) => {
    const tasks = tasksOf(schema as Schema)
    expect(tasks.length).toBeGreaterThan(Object.keys(special).length)
    for (const [key, task] of tasks) expect([key, taskShape(task)]).toEqual([key, special[key] ?? now])
  })

  it.each([
    ['explicit now', { when: { from: 'now' } }, now],
    ['today only, no name', { when: { from: '@today', until: '@today' }, set: { soldOut: true } }, { time: 'today', dated: true, ends: true, yearly: false, name: false, onlyFixes: true }],
    ['today only with a field', { fields: ['price'], when: { from: '@today', until: '@today' }, set: { soldOut: true } }, { time: 'today', dated: true, ends: true, yearly: false, name: false, onlyFixes: false }],
    ['days, yearly without a name', { fields: ['price'], when: { from: 'ask', until: 'ask', yearly: 'ask' } }, { time: 'days', dated: true, ends: true, yearly: true, name: false, onlyFixes: false }],
    ['an empty set', { when: { from: '@today', until: '@today' }, set: {} }, { time: 'today', dated: true, ends: true, yearly: false, name: false, onlyFixes: false }],
  ] as const)('%s', (_name, rest, shape) => {
    expect(taskShape({ id: 't', label: 'T', kind: 'edit', fields: [], ...rest } as Task)).toEqual(shape)
  })
})

describe('doneToday (a today-only press that would change nothing)', () => {
  const task = (rest: object) => ({ id: 't', label: 'T', kind: 'edit', fields: [], ...rest }) as Task
  const today = { when: { from: '@today', until: '@today' } }

  // Wrong behaviour caught: Today offers a press the server refuses ("Heute geschlossen" on a closed day), or hides one
  // the server takes (a value that differs, a task that asks a field, a task with days).
  it.each([
    ['every fixed value holds', task({ ...today, set: { closed: true } }), { closed: true }, true],
    ['a fixed value differs', task({ ...today, set: { closed: true } }), { closed: false }, false],
    ['the value is missing', task({ ...today, set: { closed: true } }), {}, false],
    ['an object in another key order', task({ ...today, set: { price: { amount: 0, unit: 'piece' } } }), { price: { unit: 'piece', amount: 0 } }, true],
    ['two values, one differs', task({ ...today, set: { closed: true, note: 'x' } }), { closed: true, note: 'y' }, false],
    ['the task asks a field', task({ ...today, fields: ['note'], set: { closed: true } }), { closed: true }, false],
    ['nothing fixed', task({ ...today, set: {} }), { closed: true }, false],
    ['a task with days', task({ when: { from: 'ask', until: 'ask' }, set: { closed: true } }), { closed: true }, false],
    ['a task without when', task({ set: { closed: true } }), { closed: true }, false],
    ['a create task', { id: 'add', label: 'Add', kind: 'create' } as Task, { closed: true }, false],
  ] as const)('%s', (_name, t, now, done) => {
    expect(doneToday(t, now)).toBe(done)
  })
})
