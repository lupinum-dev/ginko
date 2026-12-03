/** Removes `<locale>: '…'` entries (one-line string values) from the object literals of a source fragment. */
export function pruneMaps(source: string, locale: string): string
/** Cuts the labels (`{ de: 'Titel', en: 'Title' }`) to the site's languages; English stays when the main language has none. */
export function pruneLabels(source: string, chosen: readonly string[]): string
