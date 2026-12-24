// The id of an entry in a bundle (checkpoint 5, D1): `<brick>/<name>` in both homes. Files read it from the file's
// path; the platform stores entries, their refs and their links by Convex id and maps them here before it serves a
// bundle, so a page, a ref and a link see the same id wherever the content lives.
import type { Bundle } from './bundle.ts'
import type { ComponentRegistry } from './components.ts'
import { mapTrees } from './links.ts'
import type { StoredEntry } from './resolve.ts'
import type { Field, Fields, Json, Schema } from './types.ts'

/** The bundle id of a collection entry with the fixed name `name`. A single has no id of its own: its brick key stands for it. */
export function entryId(brick: string, name: string): string {
  return `${brick}/${name}`
}

/**
 * The id a bundle names a stored entry by (D162): a single by its brick key, a named collection entry `<brick>/<name>`,
 * and a collection entry without a name by its stored id, until the upgrade of checkpoint 6 gives every entry a name
 * (internals/migrations.md). The platform's bundle and the contract corpus both map stored rows with it.
 */
export function bundleIdOf(entry: { id: string; brick: string; single: boolean; name?: string }): string {
  if (entry.single) return entry.brick
  return entry.name === undefined ? entry.id : entryId(entry.brick, entry.name)
}

/**
 * The data with every entry id of a `ref` field (one id, or a list with `multiple`, also in list and rows rows) found
 * in `map` replaced by its new id. Unknown ids stay as they are. The import maps exported ids to stored ones with it;
 * the platform's bundle maps stored ids to bundle ids.
 */
export function remapEntryRefs(fields: Fields, data: Record<string, Json>, map: ReadonlyMap<string, string>): Record<string, Json> {
  const swap = (id: Json): Json => (typeof id === 'string' ? (map.get(id) ?? id) : id)
  const walk = (field: Field, value: Json): Json => {
    if (value === null) return value
    if (field.type === 'ref') return Array.isArray(value) ? value.map(swap) : swap(value)
    if (field.type !== 'list' && field.type !== 'rows') return value
    const swapRow = (row: Json): Json => {
      if (!isRecord(row)) return row
      const out: Record<string, Json> = { ...row }
      for (const [key, inner] of Object.entries(field.of)) if (out[key] !== undefined) out[key] = walk(inner, out[key]!)
      return out
    }
    if (field.type === 'list' && Array.isArray(value)) return value.map(swapRow)
    if (field.type === 'rows' && isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, row]) => [key, swapRow(row)]))
    return value
  }
  const out: Record<string, Json> = { ...data }
  for (const [name, field] of Object.entries(fields)) if (out[name] !== undefined) out[name] = walk(field, out[name]!)
  return out
}

/**
 * The stored entries with their bundle ids (`ids`: stored id → bundle id): the entry's own id and every ref in its
 * data and its dated changes. An id not in `ids` stays as it is. Links and component props live in the trees, which
 * exist only during the build: `servedBundle` maps them with the same `ids` (`withBundleRefProps`, `resolveRouteLinks`).
 */
export function withBundleIds(schema: Pick<Schema, 'bricks'>, entries: Record<string, StoredEntry[]>, ids: ReadonlyMap<string, string>): Record<string, StoredEntry[]> {
  return Object.fromEntries(Object.entries(entries).map(([key, list]) => {
    const fields = Object.hasOwn(schema.bricks, key) ? schema.bricks[key]!.fields : {}
    return [key, list.map((entry) => ({
      ...entry,
      id: ids.get(entry.id) ?? entry.id,
      data: remapEntryRefs(fields, entry.data, ids),
      ...(entry.changes ? { changes: entry.changes.map((change) => ({ ...change, set: remapEntryRefs(fields, change.set, ids) })) } : {}),
    }))]
  }))
}

/** The bundle with every component prop of type `ref` in its trees that names an id of `ids` naming the bundle id instead. */
export function withBundleRefProps(bundle: Bundle, components: ComponentRegistry | undefined, ids: ReadonlyMap<string, string>): Bundle {
  const refProps: Record<string, string[]> = {}
  for (const [tag, def] of Object.entries(components ?? {})) {
    const names = Object.entries(def.props ?? {}).filter(([, field]) => field.type === 'ref').map(([name]) => name)
    if (names.length) refProps[tag] = names
  }
  if (!Object.keys(refProps).length) return bundle
  const mapNodes = (nodes: Json[]): Json[] => nodes.map((node) => {
    if (!Array.isArray(node) || typeof node[0] !== 'string' || !isRecord(node[1])) return node
    const [tag, props, ...children] = node as [string, Record<string, Json>, ...Json[]]
    let next = props
    for (const name of Object.hasOwn(refProps, tag) ? refProps[tag]! : []) {
      const to = typeof props[name] === 'string' ? ids.get(props[name]) : undefined
      if (to !== undefined) next = { ...next, [name]: to }
    }
    return [tag, next, ...mapNodes(children)]
  })
  return mapTrees(bundle, (tree) => ({ ...tree, nodes: mapNodes(tree.nodes), ...(tree.summary ? { summary: mapNodes(tree.summary) } : {}) }))
}

function isRecord(v: unknown): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
