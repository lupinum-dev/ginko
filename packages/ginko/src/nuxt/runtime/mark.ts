// The mark `v-ginko` (checkpoint 4 slice 6): `v-ginko="dish.item"` names the entry an element shows, so the Studio's
// website view can outline it and open its tasks. It writes `data-ginko="<id>"` only inside the Studio's frame (while the
// preview state is set); on the public website, and in every server-rendered page, it writes nothing. What draws and
// listens is in the preview listener (preview-listener.ts), never here: every visitor loads this file.
import type { ObjectDirective } from 'vue'

/** An entry (anything with its `id`: an item, a single from `useGinko`), its id, or nothing for an entry that may be missing. */
export type MarkValue = { id: string } | string | null | undefined

const idOf = (value: MarkValue) => (typeof value === 'string' ? value : value?.id) || undefined

/** The directive; `inFrame` says whether the page is shown in the Studio's frame now. */
export function ginkoMark(inFrame: () => boolean): ObjectDirective<HTMLElement, MarkValue> {
  const write = (el: HTMLElement, value: MarkValue) => {
    const id = inFrame() ? idOf(value) : undefined
    if (id) el.setAttribute('data-ginko', id)
    else el.removeAttribute('data-ginko')
  }
  return {
    mounted: (el, binding) => write(el, binding.value),
    updated: (el, binding) => write(el, binding.value),
    // The server never writes the mark: the HTML a visitor gets is the same with or without marks.
    getSSRProps: () => ({}),
  }
}
