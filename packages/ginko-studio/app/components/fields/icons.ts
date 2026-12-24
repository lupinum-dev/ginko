// The icon picker's search and the preview's drawings (`format: 'icon'` texts). The editor provides both
// (provideSiteIcons: the platform's `icons.find` and `icons.drawings`), so the Studio never ships the icon set.
import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'
import type { IconDrawing } from '@lupinum/ginko/internal'

export interface FoundIcon { name: string; body: string; viewBox: string }
export interface FoundIcons { total: number; items: FoundIcon[] }
export interface IconSearch {
  /** The icons whose name holds every word of `text`, at most `limit`; undefined while loading or while `text` is undefined. Call once in setup. */
  find: (text: () => string | undefined, limit: number) => ComputedRef<FoundIcons | undefined>
  /** The drawings of the set's icons `names` (bare names), by name; undefined while loading or with no names. Call once in setup. */
  drawings: (names: () => string[]) => ComputedRef<Record<string, IconDrawing> | undefined>
}
export const ICONS = Symbol('ginko:icons') as InjectionKey<IconSearch>

export function provideIcons(search: IconSearch): void {
  provide(ICONS, search)
}

export function useIcons(): IconSearch {
  return inject(ICONS, { find: () => computed(() => undefined), drawings: () => computed(() => undefined) })
}
