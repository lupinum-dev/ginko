// "Noch richtig?": a choices field with `askAgainWhen` names a text next to it; when that text changed in the main
// language and the choice did not, the person must confirm the choice (a renamed dish may need other allergens).
// Used by list rows and by entry forms, so both ask by the same rule.
import { computed, inject, provide, reactive, watchEffect, type InjectionKey } from 'vue'
import { BLOCKERS, textIn } from '@lupinum/ginko-editor'
import { isShown, stableJson } from '@lupinum/ginko/internal'
import type { Field, Fields, Json, Locale } from '@lupinum/ginko'

/**
 * Confirmations per form (keyed by its blockers): the quick-task sheet shows a list again for each language, and a
 * confirmation given in one must not be asked for again after a switch.
 */
const confirmations = new WeakMap<Map<string, string>, Map<string, string>>()

export interface Reviewed { text: string; choice: Json | undefined }

export function useStillRight(blockers = inject(BLOCKERS, undefined)) {
  /** Confirmations hold the texts that were reviewed; a later change of the text asks again (Astra phase 8). */
  const confirmed = (blockers && confirmations.get(blockers)) ?? reactive(new Map<string, string>())
  if (blockers) confirmations.set(blockers, confirmed)
  return {
    /** `saved` is undefined for something not saved yet: a new dish has nothing to be still right. */
    asks(id: string, now: Reviewed, saved: Reviewed | undefined): boolean {
      if (!saved || confirmed.get(id) === now.text) return false
      return now.text !== saved.text && stableJson(now.choice ?? null) === stableJson(saved.choice ?? null)
    },
    confirm(id: string, text: string) { confirmed.set(id, text) },
  }
}

/** The questions about the entry's own choices fields, for the component that shows them (EntryFields). */
export interface AskedFields {
  asks: (key: string) => boolean
  confirm: (key: string) => void
}
export const ASKED_FIELDS: InjectionKey<AskedFields> = Symbol('ginko:asked-fields')

/**
 * Asks for the root fields of a form. The form engine calls it, so every form blocks its save by the same rule,
 * whichever component draws the fields and whichever language is open.
 */
export function provideAskedFields(blockers: Map<string, string>, o: {
  fields: () => Fields
  draft: () => Record<string, Json | undefined>
  /** The stored values; empty for a new entry, which is never asked about. */
  baseline: () => Record<string, Json | undefined>
  main: () => Locale
  /** The sentence of a save that is blocked by the question. */
  text: (field: Field) => string
}) {
  const stillRight = useStillRight(blockers)
  const blockerKey = (key: string) => `${key}.askAgain`
  const askedKey = (field: Field | undefined) => (field?.type === 'choices' ? field.askAgainWhen : undefined)
  // Only a change in the main language asks: a translation does not change the dish.
  const asking = computed(() => new Set(Object.entries(o.fields()).filter(([key, field]) => {
    const asked = askedKey(field)
    const [draft, baseline] = [o.draft(), o.baseline()]
    if (asked === undefined || !isShown(field, draft)) return false
    const saved = key in baseline ? { text: textIn(baseline[asked], o.main()), choice: baseline[key] } : undefined
    return stillRight.asks(blockerKey(key), { text: textIn(draft[asked], o.main()), choice: draft[key] }, saved)
  }).map(([key]) => key)))
  // At once, not before the next render: a save right after the input must already be blocked.
  watchEffect(() => {
    for (const [key, field] of Object.entries(o.fields())) {
      if (askedKey(field) === undefined) continue
      if (asking.value.has(key)) blockers.set(blockerKey(key), o.text(field))
      else blockers.delete(blockerKey(key))
    }
  }, { flush: 'sync' })
  provide(ASKED_FIELDS, {
    asks: (key) => asking.value.has(key),
    confirm: (key) => stillRight.confirm(blockerKey(key), textIn(o.draft()[askedKey(o.fields()[key])!], o.main())),
  })
}
