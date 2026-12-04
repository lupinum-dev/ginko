// "Neu" in a repeating collection (`repeats`): the list and the full editor offer the same free periods, read from the
// brick's live entries as Today reads them (`entries.ofBricks`, slim rows keep the start).
import { api } from '#convex/api'
import type { Schema } from '@lupinum/ginko/internal'
import { freePeriods, repeatsOf, type FreePeriod } from '../utils/periods'

/** The free periods of the brick `key`; undefined for a brick without `repeats` and while the entries load. */
export function useFreePeriods(o: { site: () => string; schema: () => Schema | undefined; key: () => string; today: () => string }) {
  const repeats = computed(() => repeatsOf(o.schema()?.bricks[o.key()]))
  const read = useConvexQuery(api.entries.ofBricks, () => (repeats.value ? { site: o.site(), bricks: [o.key()], slim: true } : 'skip'), { server: false })
  return computed<FreePeriod[] | undefined>(() => {
    const schema = o.schema()
    const rows = read.data.value
    if (!repeats.value || !schema || !rows || !o.today()) return undefined
    return freePeriods(schema, repeats.value, rows, o.today())
  })
}
