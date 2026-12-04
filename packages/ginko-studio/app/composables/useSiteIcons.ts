// The icon fields of a form on one site: the picker asks the platform (icons.find) for the matches and their drawings,
// the preview (icons.drawings) for the drawings of the names its bundle uses.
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
    drawings: (names) => {
      const { data } = useConvexQuery(api.icons.drawings, () => (names().length ? { site: site(), names: names() } : 'skip'))
      return computed(() => data.value ?? undefined)
    },
  })
}
