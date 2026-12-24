// The language maps of a site's source cut to its languages: create-ginko for a template (template-files.mjs
// pruneLocales) and `ginko add | update` for a feature's app/bricks files (@lupinum/ginko bundles this file), so both
// write the same bytes and the note of ginko.features.json matches what update compares with. No imports: it is
// bundled into another package.

/** A string literal on one line, with escaped quotes inside: `'L\'eau'`. */
const STRING = `(?:'(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*")`

/** Removes `<locale>: '…'` entries (one-line string values) from the object literals of a source fragment. */
export function pruneMaps(source, locale) {
  const key = `(?<q>['"]?)${locale}\\k<q>\\s*:\\s*${STRING}`
  return source
    // a later entry, with the comma before it: `{ en: '/a', de: '/b' }`, or `'/a',\n  de: '/b',`
    .replace(new RegExp(`\\s*,\\s*${key}(?=\\s*[,}\\n])`, 'g'), '')
    // the first entry, with the comma after it: `{ de: '/b', en: '/a' }`
    .replace(new RegExp(`(\\{\\s*)${key}\\s*,\\s*`, 'g'), '$1')
    // the only entry
    .replace(new RegExp(`\\{\\s*${key}\\s*\\}`, 'g'), '{}')
}

/** An object literal whose keys are all two-letter codes with string values: `{ de: 'Titel', en: 'Title' }`. */
const LANGUAGE_MAP = new RegExp(`\\{\\s*(?:(?<q>['"]?)[a-z]{2}\\k<q>\\s*:\\s*${STRING}\\s*,?\\s*)+\\}`, 'g')

/**
 * Cuts the labels of bricks, fields and tasks (`{ de: 'Titel', en: 'Title', fr: 'Titre' }`, the text an editor reads
 * in the Studio) to the languages of the site. A label needs the main language or English (Ginko's rule), so English
 * stays when the main language has no text. A map with none of the site's languages and no English stays whole: it
 * is not a label (`{ id: 'edit' }`).
 */
export function pruneLabels(source, chosen) {
  return source.replace(LANGUAGE_MAP, (map) => {
    const present = [...map.matchAll(new RegExp(`(?<q>['"]?)([a-z]{2})\\k<q>\\s*:\\s*${STRING}`, 'g'))].map((entry) => entry[2])
    const kept = present.filter((code) => chosen.includes(code))
    if (!kept.includes(chosen[0]) && present.includes('en') && !kept.includes('en')) kept.push('en')
    if (!kept.length) return map
    return present.filter((code) => !kept.includes(code)).reduce(pruneMaps, map)
  })
}
