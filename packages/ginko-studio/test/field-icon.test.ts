// @vitest-environment happy-dom
// A text with `format: 'icon'` in the entry form: a picker with a search box and a grid of drawings from the platform.
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { computed } from 'vue'
import type { Field } from '@lupinum/ginko'
import GinkoField from '../app/components/fields/GinkoField.vue'
import GinkoFieldIcon from '../app/components/fields/GinkoFieldIcon.vue'
import { ICONS, type FoundIcon } from '../app/components/fields/icons'

// A small stand-in for the platform's search: names that hold every word, by alphabet. `asked` records each search sent.
const NAMES = ['book', 'book-open', 'heart', 'leaf', ...Array.from({ length: 60 }, (_, i) => `tree-${String(i).padStart(2, '0')}`)]
const asked: string[] = []
const icon = (name: string): FoundIcon => ({ name, body: `<path d="${name}"/>`, viewBox: '0 0 24 24' })
const provide = {
  [ICONS as symbol]: {
    find: (text: () => string | undefined, limit: number) => computed(() => {
      const typed = text()
      if (typed === undefined) return undefined
      if (limit > 1) asked.push(typed)
      const words = typed.split(/[\s-]+/).filter(Boolean)
      const all = NAMES.filter((n) => words.every((w) => n.includes(w)))
      return { total: all.length, items: all.slice(0, limit).map(icon) }
    }),
  },
}

const wrappers: Array<{ unmount(): void }> = []
beforeEach(() => { vi.useFakeTimers(); asked.length = 0 })
afterEach(() => { wrappers.splice(0).forEach((w) => w.unmount()); document.body.innerHTML = ''; vi.useRealTimers() })
const mounted = (modelValue: string, optional = false) => {
  const wrapper = mount(GinkoFieldIcon, { props: { id: 'icon', modelValue, invalid: false, optional }, attachTo: document.body, global: { provide } })
  wrappers.push(wrapper)
  return wrapper
}
const button = () => document.getElementById('icon') as HTMLButtonElement
const search = () => document.querySelector<HTMLInputElement>('input[type="search"]')!
const cells = () => [...document.querySelectorAll<HTMLButtonElement>('button[title]')]
const line = () => document.querySelector('[role="status"]')?.textContent?.trim()
async function openPicker() {
  button().click()
  await flushPromises()
  await vi.runAllTimersAsync()
}
async function type(text: string) {
  search().value = text
  search().dispatchEvent(new Event('input'))
  await vi.advanceTimersByTimeAsync(150)
  await flushPromises()
}

describe('the icon picker', () => {
  // Wrong behaviour caught: an icon field shows a text box, and the owner types a German word that is no icon.
  test('the form shows an icon field as the picker', async () => {
    const field = { type: 'text', label: 'Symbol', format: 'icon', optional: true } as Field
    wrappers.push(mount(GinkoField, { props: { field, modelValue: 'leaf', path: 'icon', locale: 'de', locales: ['de'], issues: [] }, attachTo: document.body, global: { provide } }))
    await flushPromises()
    expect(document.querySelector('input')).toBeNull()
    expect(document.querySelector('button[aria-haspopup="dialog"]')?.textContent?.trim()).toBe('leaf')
  })

  // Wrong behaviour caught: the field shows a stored `lucide:leaf` as raw text without its drawing, an empty field shows
  // nothing to click, or an icon the site draws itself (`docs:leaf`) shows as the Lucide icon of the same name.
  test.each([
    ['leaf', 'leaf', 'leaf'],
    ['lucide:leaf', 'leaf', 'leaf'],
    ['', 'Icon wählen', ''],
    ['docs:leaf', 'docs:leaf', ''],
  ])('the button for %j shows %s', async (value, shown, drawn) => {
    mounted(value)
    await flushPromises()
    expect(button().textContent?.trim()).toBe(shown)
    // The drawing, not the chevron (a Lucide component).
    expect(button().querySelector('svg:not(.lucide) path')?.getAttribute('d') ?? '').toBe(drawn)
  })

  // Wrong behaviour caught: every key sends a search; the search box is not focused on open; a pick does not close the
  // popover or give the focus back to the field.
  test('searches after a pause, picks with a click and gives the focus back', async () => {
    const wrapper = mounted('')
    await openPicker()
    expect(document.activeElement).toBe(search())
    expect(asked).toEqual([''])
    search().value = 'bo'
    search().dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(100)
    await type('book')
    expect(asked).toEqual(['', 'book'])
    expect(cells().map((c) => c.title)).toEqual(['book', 'book-open'])
    expect(line()).toBe('2 Icons')
    cells()[1]!.click()
    await flushPromises()
    await vi.runAllTimersAsync()
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual(['book-open'])
    expect(search()).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  // Wrong behaviour caught: the grid cannot be reached without a mouse, or Escape leaves the focus in the void.
  test('the keyboard reaches the grid from the search box, moves in it and Escape gives the focus back', async () => {
    mounted('leaf')
    await openPicker()
    // The chosen icon carries the ring and takes the focus first.
    search().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement?.getAttribute('title')).toBe('leaf')
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true')
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.activeElement?.getAttribute('title')).toBe('tree-00')
    await flushPromises()
    expect(cells().filter((c) => c.tabIndex === 0).map((c) => c.title)).toEqual(['tree-00'])
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flushPromises()
    await vi.runAllTimersAsync()
    expect(search()).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  // Wrong behaviour caught: more matches than drawings shown, without saying so; no match shows an empty box.
  test.each([
    ['', 'Die ersten 48 von 64. Tippe weiter, um die Auswahl kleiner zu machen.', 48],
    ['buch', 'Kein Icon gefunden. Die Namen sind englisch, zum Beispiel „book“ oder „heart“.', 0],
  ])('the line under the grid for %j', async (text, expected, count) => {
    mounted('')
    await openPicker()
    await type(text)
    expect(cells()).toHaveLength(count)
    expect(line()).toBe(expected)
  })

  // Wrong behaviour caught: a required field can be emptied, or an optional one cannot.
  test.each([[true, 'leaf', true], [false, 'leaf', false], [true, '', false]])('"Kein Icon" for optional %s with %j: %s', async (optional, value, shown) => {
    const wrapper = mounted(value, optional)
    await openPicker()
    const none = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Kein Icon')
    expect(Boolean(none)).toBe(shown)
    if (!none) return
    none.click()
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual([undefined])
  })
})
