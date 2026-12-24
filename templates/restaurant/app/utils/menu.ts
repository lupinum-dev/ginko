// Synced from templates/_features/menu/app/utils/menu.ts by `pnpm templates sync`. Edit the source, not this copy.
// The menu's rules without Vue or Nuxt: useMenu uses them (auto-imported from app/utils/); tests import this file directly.

/**
 * The dishes of `items` (the menu's bundle items) that are on the menu. `useGinko` already gives each dish its values of
 * today (a cached page over midnight, a file site built last week), so `data` is read as it is.
 */
export function dishesOn<I extends { data: { onMenu?: boolean | null } }>(items: readonly I[]): { item: I; data: I['data'] }[] {
  return items.filter((item) => item.data.onMenu !== false).map((item) => ({ item, data: item.data }))
}
