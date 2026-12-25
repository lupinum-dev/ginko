// What every function of functions.ts shares: the options and labels in the Studio's languages.
import type { Label } from '../core/types.ts'

export { studioLabel as t } from '../core/labels.ts'

/** Options every function of functions.ts takes. */
export interface BasicsOptions {
  /** Replaces the brick's label in the Studio: a text, or one text per language. */
  label?: Label
}

/** Options of a pattern that also has a restaurant's form. */
export interface TradeOptions extends BasicsOptions {
  /**
   * `'restaurant'`: a restaurant's wording, times, fields and quick tasks. It is a different stored model from the
   * general one: a site on a platform keeps the one it has released. Goes with `menu()` and `lunch()`.
   */
  for?: 'restaurant'
}
