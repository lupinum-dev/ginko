// The values of text fields with a `format`, walked over a served bundle.
import type { Bundle, Holding, Upcoming } from './bundle.ts'
import type { Fields, Schema, TextField } from './types.ts'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Where a value is: its brick, its entry (the brick's key for a single) and its field path, as `mapTrees` names it. */
export type At = { brick: string; id: string; field: string }

/**
 * Calls `fn` for every non-empty value of a text field with this `format` (also in list and rows cells, and in the values
 * ahead and holding) with where it is; its result replaces the value. No mutation. The one walk over the values of a text
 * format: the link values (`links.ts`) and the icon names (`icons.ts`).
 */
export function mapTextValues(bundle: Bundle, schema: Pick<Schema, 'bricks'>, format: NonNullable<TextField['format']>, fn: (value: string, at: At) => string): Bundle {
  const walk = (fields: Fields, data: Record<string, unknown>, at: { brick: string; id: string }, prefix: string): Record<string, unknown> => {
    const out = { ...data }
    for (const [key, field] of Object.entries(fields)) {
      const value = data[key]
      const path = prefix ? `${prefix}.${key}` : key
      if (field.type === 'text' && field.format === format && typeof value === 'string' && value !== '') out[key] = fn(value, { ...at, field: path })
      else if (field.type === 'list' && Array.isArray(value)) out[key] = value.map((row, i) => (isRecord(row) ? walk(field.of, row, at, `${path}.${i}`) : row))
      else if (field.type === 'rows' && isRecord(value)) out[key] = Object.fromEntries(Object.entries(value).map(([k, row]) => [k, isRecord(row) ? walk(field.of, row, at, `${path}.${k}`) : row]))
    }
    return out
  }
  const ahead = (fields: Fields, of: { upcoming?: Upcoming[]; holding?: Holding[] }, at: { brick: string; id: string }) => ({
    ...(of.upcoming ? { upcoming: of.upcoming.map((u) => ({ ...u, data: walk(fields, u.data, at, `upcoming.${u.from}`) })) } : {}),
    ...(of.holding ? { holding: of.holding.map((h) => ({ ...h, data: walk(fields, h.data, at, `holding.${h.from}`), normal: walk(fields, h.normal, at, `holding.${h.from}.normal`) })) } : {}),
  })
  const bricks = Object.fromEntries(Object.entries(bundle.bricks).map(([key, b]) => {
    const fields = Object.hasOwn(schema.bricks, key) ? schema.bricks[key]!.fields : undefined
    if (!fields) return [key, b]
    return [key, b.kind === 'single'
      ? { ...b, data: walk(fields, b.data, { brick: key, id: key }, ''), ...ahead(fields, b, { brick: key, id: key }) }
      : { ...b, items: b.items.map((item) => ({ ...item, data: walk(fields, item.data, { brick: key, id: item.id }, ''), ...ahead(fields, item, { brick: key, id: item.id }) })) }]
  }))
  return { ...bundle, bricks } as Bundle
}
