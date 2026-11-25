// The one toast of the Studio (useToast). Only vue-sonner, which draws it, is replaced.
import { expect, test, vi } from 'vitest'

const shown = vi.hoisted(() => [] as string[])
vi.mock('vue-sonner', () => ({ toast: { success: (text: string) => shown.push(text), error: (text: string) => shown.push(text), dismiss: () => {} } }))

const { useToast } = await import('../app/composables/useToast')

// Round O6 of the slice 4 break-it. Wrong behaviour caught: a message whose last word is a short month ("6. Jan.")
// ends with two full stops ("… bis 6. Jan.."), or the fix eats an ellipsis or the stop after a full word.
test.each([
  ['a short month at the end', 'Die Änderung gilt jetzt jedes Jahr von 1. Dez. bis 6. Jan..', 'Die Änderung gilt jetzt jedes Jahr von 1. Dez. bis 6. Jan.'],
  ['a full word at the end', 'Die Änderung gilt jetzt von 1. Dezember bis 6. Jänner.', 'Die Änderung gilt jetzt von 1. Dezember bis 6. Jänner.'],
  ['an ellipsis', 'Wird gespeichert...', 'Wird gespeichert...'],
])('a message with %s ends with one full stop', (_case, text, expected) => {
  shown.length = 0
  useToast().show(text)
  expect(shown).toEqual([expected])
})
