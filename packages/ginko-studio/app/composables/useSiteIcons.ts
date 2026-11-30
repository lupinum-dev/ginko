// The icon fields of a form on one site: the picker asks the platform (icons.find) for the matches and their drawings.
import { api } from '#convex/api'
import { provideIcons } from '../components/fields/icons'

export function provideSiteIcons(site: () => string): void {
  provideIcons({
    find: (text, limit) => {
      const { data } = useConvexQuery(api.icons.find, () => {
        const typed = text()
        return typed === undefined ? 'skip' : { site: site(), text: typed, limit }
      })
      return computed(() => data.value ?? undefined)
    },
  })
}
