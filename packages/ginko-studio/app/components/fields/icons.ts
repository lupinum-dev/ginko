// The icon picker's search (`format: 'icon'` texts). The editor provides it (provideSiteIcons: the platform's
// `icons.find`), so the Studio never ships the icon set.
import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'

export interface FoundIcon { name: string; body: string; viewBox: string }
export interface FoundIcons { total: number; items: FoundIcon[] }
export interface IconSearch {
  /** The icons whose name holds every word of `text`, at most `limit`; undefined while loading or while `text` is undefined. Call once in setup. */
  find: (text: () => string | undefined, limit: number) => ComputedRef<FoundIcons | undefined>
}
export const ICONS = Symbol('ginko:icons') as InjectionKey<IconSearch>

export function provideIcons(search: IconSearch): void {
  provide(ICONS, search)
}

export function useIcons(): IconSearch {
  return inject(ICONS, { find: () => computed(() => undefined) })
}
