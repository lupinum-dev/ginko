import { describe, expect, it } from 'vitest'
import restaurant from '../../../../sites/restaurant/ginko.config.ts'
import { createAsks, serializeSchema } from '../../src/core/index.ts'

describe('createAsks (what a create task asks)', () => {
  const dishes = serializeSchema(restaurant).bricks.menu!

  // Wrong behaviour caught: a create task with `fields` still asks for (and the assistant still offers) every field.
  it('asks only the listed fields; without a list, every field but the slug', () => {
    const asked = (task?: { fields?: readonly string[] }) => Object.keys(dishes.fields).filter((key) => createAsks(dishes, key, task as never))
    expect(asked({ fields: ['name', 'price', 'soldOutOn'] })).toEqual(['name', 'price', 'soldOutOn'])
    expect(asked({ fields: ['name'] })).toEqual(['name'])
    expect(asked()).toEqual(asked({}))
    expect(asked()).toEqual(['category', 'name', 'description', 'price', 'allergens', 'veg', 'onMenu', 'soldOutOn'])
  })
})
