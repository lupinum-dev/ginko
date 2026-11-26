// Synced from templates/_features/menu/app/utils/menu.ts by `pnpm templates sync`. Edit the source, not this copy.
// The menu's rules without Vue or Nuxt: useMenu uses them (auto-imported from app/utils/); tests import this file directly.
import { valuesOn } from '@lupinum/ginko'

/**
 * The dishes of `items` (the menu's bundle items) on the menu on `today`, each with its values of that day (`valuesOn`,
 * so a bundle made before today is read right: a cached page over midnight, a file site built last week).
 */
export function dishesOn<I extends Parameters<typeof valuesOn>[0] & { data: { onMenu?: boolean | null } }>(items: readonly I[], today: string): { item: I; data: I['data'] }[] {
  return items.map((item) => ({ item, data: valuesOn(item, today).data })).filter(({ data }) => data.onMenu !== false)
}
