// Icons named by a text with `format: 'icon'`: a name of the Lucide set. The bundle carries the drawing of each name its
// entries use (`Bundle.icons`), so a page draws it without an icon set in the browser and without a rebuild.
const NAME = /^(?:lucide:)?([a-z0-9]+(?:-[a-z0-9]+)*)$/

/**
 * The bare name an icon value names: `book-open`, also for the older `lucide:book-open` (stored values keep their form);
 * undefined for a value that is no name (capitals, spaces, another set's prefix).
 */
export function iconName(value: string): string | undefined {
  return NAME.exec(value)?.[1]
}
