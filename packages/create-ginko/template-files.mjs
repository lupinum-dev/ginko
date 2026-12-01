// What create-ginko does to the files of a copied template: pick its languages and move its sample dates to today.
// scripts/templates.ts (the monorepo's template gates and `sync --check`) uses the same functions.
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Lockfiles: a template commits none (it installs from the repository root), and a new site makes its own. */
export const lockfiles = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb', 'npm-shrinkwrap.json']
/** Build output, installs, secrets, lockfiles and test results: never copied out of a template into a new site. */
export const notCopied = new Set(['node_modules', '.nuxt', '.output', '.data', '.env', 'test-results', ...lockfiles])

/** File types that `@lupinum/ginko-content` reads and whose top-level keys this module can find (no JSON, no CSV). */
const textTypes = ['md', 'yml', 'yaml']

/**
 * What create-ginko needs to know about a template's config, computed in the monorepo (build.mjs), where the config
 * can be imported: its locales, and per brick the date fields to move. A brick's dates move when the brick hides
 * entries after a date (`showUntil`) or shows the next date on the Studio's Today page
 * (`status: { next }`), and for the `sessions` brick. A brick with `repeats` (the lunch week) moves only its start
 * field, so a new site opens with a current week. Other dates (a post's date, holidays, a changelog) stay.
 */
export function manifestOf(site) {
  const shift = {}
  for (const [key, brick] of Object.entries(site.bricks)) {
    if (brick.repeats) {
      shift[key] = [brick.repeats.start]
      continue
    }
    const timed = brick.showUntil !== undefined || brick.status?.next !== undefined || key === 'sessions'
    if (!timed) continue
    const fields = Object.entries(brick.fields).filter(([, field]) => field.type === 'date' || field.type === 'daterange').map(([name]) => name)
    if (fields.length) shift[key] = fields
  }
  // A platform site: an owner edits a brick in the Studio (AGENTS.md then names pull, diff, push and release).
  return { locales: [...site.locales], shift, platform: (site.studio?.bricks?.length ?? 0) > 0 }
}

const day = 24 * 60 * 60 * 1000
const isoDay = (time) => new Date(time).toISOString().slice(0, 10)
const timeOf = (iso) => Date.parse(`${iso}T00:00:00Z`)

/** Days from `anchor` to `today` (both `YYYY-MM-DD`), rounded towards zero to whole weeks, so weekdays stay. */
export function weeksShift(anchor, today) {
  return Math.trunc((timeOf(today) - timeOf(anchor)) / day / 7) * 7
}

export const addDays = (iso, days) => isoDay(timeOf(iso) + days * day)

/** The content files of one brick: `content/<brick>.<ext>` (a single, with translations) and all files below `content/<brick>/`. */
function brickFiles(dir, brick) {
  const content = join(dir, 'content')
  if (!existsSync(content)) return []
  const files = readdirSync(content).filter((name) => name.split('.')[0] === brick && textTypes.includes(name.split('.').at(-1))).map((name) => join(content, name))
  const folder = join(content, brick)
  if (existsSync(folder) && statSync(folder).isDirectory()) {
    for (const name of readdirSync(folder, { recursive: true })) {
      const path = join(folder, String(name))
      if (textTypes.includes(path.split('.').at(-1)) && statSync(path).isFile()) files.push(path)
    }
  }
  return files
}

const DATE = /\b(\d{4}-\d{2}-\d{2})\b/g

/**
 * Calls `edit` on the lines of the given top-level keys: a Markdown file's frontmatter or a whole YAML file. A key's
 * value is its own line plus the indented lines below it (`when:` with `from:` and `to:`). The Markdown body is never
 * touched, so a date in running text stays as written.
 */
function editFields(text, isMarkdown, fields, edit) {
  const lines = text.split('\n')
  let start = 0
  let end = lines.length
  if (isMarkdown) {
    if (lines[0]?.trim() !== '---') return text
    start = 1
    end = lines.findIndex((line, i) => i > 0 && line.trim() === '---')
    if (end < 0) return text
  }
  let inField = false
  for (let i = start; i < end; i++) {
    const line = lines[i]
    if (/^\S/.test(line)) inField = fields.some((field) => line.startsWith(`${field}:`))
    if (inField) lines[i] = edit(line)
  }
  return lines.join('\n')
}

/** Moves every date of the manifest's fields by `days`. Returns the content files it changed (relative paths). */
export function shiftDates(dir, shift, days) {
  const changed = []
  if (!days) return changed
  for (const [brick, fields] of Object.entries(shift)) {
    for (const path of brickFiles(dir, brick)) {
      const text = readFileSync(path, 'utf8')
      const next = editFields(text, path.endsWith('.md'), fields, (line) => line.replace(DATE, (iso) => addDays(iso, days)))
      if (next !== text) {
        writeFileSync(path, next)
        changed.push(relative(dir, path))
      }
    }
  }
  return changed
}

/** Every date in the manifest's fields, for the check that a template still has enough future samples. */
export function sampleDates(dir, shift) {
  const dates = []
  for (const [brick, fields] of Object.entries(shift)) {
    for (const path of brickFiles(dir, brick)) {
      editFields(readFileSync(path, 'utf8'), path.endsWith('.md'), fields, (line) => {
        dates.push(...(line.match(DATE) ?? []))
        return line
      })
    }
  }
  return dates.sort()
}

/** A string literal on one line, with escaped quotes inside: `'L\'eau'`. */
const STRING = `(?:'(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*")`

/** Removes `<locale>: '…'` entries (one-line string values) from the object literals of a source fragment. */
function pruneMaps(source, locale) {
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
function pruneLabels(source, chosen) {
  return source.replace(LANGUAGE_MAP, (map) => {
    const present = [...map.matchAll(new RegExp(`(?<q>['"]?)([a-z]{2})\\k<q>\\s*:\\s*${STRING}`, 'g'))].map((entry) => entry[2])
    const kept = present.filter((code) => chosen.includes(code))
    if (!kept.includes(chosen[0]) && present.includes('en') && !kept.includes('en')) kept.push('en')
    if (!kept.length) return map
    return present.filter((code) => !kept.includes(code)).reduce(pruneMaps, map)
  })
}

/**
 * Splits ginko.config.ts at its locale maps: the object after `languages:`, `route:`, `pages:` and `entries:` (whose
 * values are paths or path maps) goes through `inMaps`, the source around them through `elsewhere`.
 */
function editConfig(source, inMaps, elsewhere) {
  let out = ''
  let from = 0
  for (const match of source.matchAll(/\b(?:languages|route|pages|entries)\s*:\s*\{/g)) {
    const open = match.index + match[0].length - 1
    if (open < from) continue
    let depth = 0
    let close = open
    for (; close < source.length; close++) {
      if (source[close] === '{') depth++
      else if (source[close] === '}' && --depth === 0) break
    }
    out += elsewhere(source.slice(from, open)) + inMaps(source.slice(open, close + 1))
    from = close + 1
  }
  return out + elsewhere(source.slice(from))
}

/** The top-level keys of a Markdown frontmatter or YAML file, each with its lines (a key's own line and the indented
 *  lines below it); lines before the first key form a block without key. Undefined for other files. */
function fieldBlocks(text, isMarkdown) {
  const lines = text.split('\n')
  let start = 0
  let end = lines.length
  if (isMarkdown) {
    // No frontmatter: no fields yet. Fields it gets (the main-only ones of a main-language swap) open a frontmatter.
    if (lines[0]?.trim() !== '---') return { blocks: [], join: (list) => (list.length ? ['---', ...list.flatMap((b) => b.lines), '---', '', ...lines] : lines).join('\n') }
    start = 1
    end = lines.findIndex((line, i) => i > 0 && line.trim() === '---')
    if (end < 0) return undefined
  }
  const blocks = []
  for (let i = start; i < end; i++) {
    const key = /^([^\s#:-][^:]*):/.exec(lines[i])?.[1]
    if (key !== undefined || !blocks.length) blocks.push({ key, lines: [lines[i]] })
    else blocks.at(-1).lines.push(lines[i])
  }
  const join = (list) => [...lines.slice(0, start), ...list.flatMap((b) => b.lines), ...lines.slice(end)].join('\n')
  return { blocks, join }
}

// A small reader and writer for the nested values of a frontmatter field: maps (`key: value`, `key:` with indented
// lines), lists (`- ` items, a map item starts on the dash line) and scalars kept as written (quotes, `[A, C]`, block
// text with `|` or `>`). Enough for content files, which tools and people write in this plain form.
const indentOf = (line) => line.length - line.trimStart().length
const isList = (line) => /^\s*-(\s|$)/.test(line)
const isBlank = (line) => line.trim() === '' || line.trim().startsWith('#')

function readNested(lines) {
  const rows = [...lines]
  let i = 0
  const skip = () => { while (i < rows.length && isBlank(rows[i])) i++ }
  const value = () => {
    skip()
    if (i >= rows.length) return { raw: '' }
    return isList(rows[i]) ? list(indentOf(rows[i])) : map(indentOf(rows[i]))
  }
  const map = (indent) => {
    const out = new Map()
    for (skip(); i < rows.length && indentOf(rows[i]) === indent && !isList(rows[i]); skip()) {
      const match = /^\s*([^:#\s][^:]*):(?:\s(.*))?$/.exec(rows[i])
      if (!match) throw new Error(`Cannot read the line "${rows[i].trim()}"`)
      i++
      const raw = (match[2] ?? '').trim()
      if (/^[|>]/.test(raw)) {
        const text = []
        while (i < rows.length && (rows[i].trim() === '' || indentOf(rows[i]) > indent)) text.push(rows[i++])
        out.set(match[1], { raw, text })
      }
      else if (raw) out.set(match[1], { raw })
      else {
        skip()
        const nested = i < rows.length && (indentOf(rows[i]) > indent || (indentOf(rows[i]) === indent && isList(rows[i])))
        out.set(match[1], nested ? value() : { raw: '' })
      }
    }
    return out
  }
  const list = (indent) => {
    const out = []
    for (skip(); i < rows.length && indentOf(rows[i]) === indent && isList(rows[i]); skip()) {
      const rest = rows[i].slice(indent + 1).trimStart()
      if (/^[^:#\s'"[{][^:]*:(\s|$)/.test(rest)) {
        // A map item: read its first key as if it stood on its own line, aligned with the keys below it.
        rows[i] = `${' '.repeat(indent + 2)}${rest}`
        out.push(map(indent + 2))
      }
      else {
        i++
        out.push({ raw: rest })
      }
    }
    return out
  }
  return value()
}

function writeNested(value, indent) {
  const pad = ' '.repeat(indent)
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (!(item instanceof Map) && !Array.isArray(item)) return [`${pad}- ${item.raw}`]
      const lines = writeNested(item, indent + 2)
      return [`${pad}- ${lines[0].slice(indent + 2)}`, ...lines.slice(1)]
    })
  }
  return [...value].flatMap(([key, v]) => {
    if (v instanceof Map || Array.isArray(v)) return [`${pad}${key}:`, ...writeNested(v, indent + 2)]
    return [`${pad}${key}:${v.raw ? ` ${v.raw}` : ''}`, ...(v.text ?? [])]
  })
}

const nested = (v) => v instanceof Map || Array.isArray(v)

/** The main value with the translation's texts in it: maps by key, lists by position. */
function overlay(main, translated) {
  if (Array.isArray(main) && Array.isArray(translated)) return main.map((item, i) => (i < translated.length ? overlay(item, translated[i]) : item))
  if (main instanceof Map && translated instanceof Map) {
    const out = new Map([...main].map(([key, v]) => [key, translated.has(key) ? overlay(v, translated.get(key)) : v]))
    for (const [key, v] of translated) if (!out.has(key)) out.set(key, v)
    return out
  }
  return translated
}

/** The main value cut to the shape of the translation: the main language's texts for the new translation file. */
function project(main, translated) {
  if (Array.isArray(translated)) return translated.map((item, i) => project(Array.isArray(main) ? main[i] : undefined, item))
  if (translated instanceof Map) {
    const out = new Map()
    for (const [key, v] of translated) {
      const own = main instanceof Map ? project(main.get(key), v) : undefined
      if (own !== undefined) out.set(key, own)
    }
    return out
  }
  return main === undefined || nested(main) ? undefined : main
}

/**
 * A field that both files have and whose value is nested: the two blocks after the swap, or undefined. A field the
 * small reader cannot read stops the copy with the file and field named: swapped as a whole, a nested field would lose
 * its photo or prices in the new main file and fail the build later, far from the cause.
 */
function swapNested(mainBlock, translatedBlock, name) {
  if (mainBlock.lines.length < 2 && translatedBlock.lines.length < 2) return undefined
  const key = mainBlock.key
  let main, translated
  try {
    [main, translated] = [mainBlock, translatedBlock].map((block) => readNested(block.lines))
  }
  catch (error) {
    throw new Error(`content/${name}: cannot swap the field "${key}" for the new main language (${error.message}). Write it in plain YAML (one "key: value" per line, lists with "- "), or copy the template with its own main language.`)
  }
  const [m, t] = [main.get(key), translated.get(translatedBlock.key)]
  if (!nested(m) || !nested(t)) return undefined
  return {
    main: { key, lines: writeNested(new Map([[key, project(m, t)]]), 0) },
    translated: { key, lines: writeNested(new Map([[key, overlay(m, t)]]), 0) },
  }
}

/**
 * The texts of a main file and its translation after they swap roles (a new main language). Fields only the main file
 * has (the language-independent ones, such as a date or a choice, which a translation must not repeat, and any field
 * the translation left to the main text) move to the new main file, so both pages show what they showed before. A
 * nested field both have (a photo with its alt text, a list of days with their dishes) is merged inside: the new main
 * file gets the whole value with the translated texts, the new translation only the texts. When the translation sets
 * its own `slug`, the old main file keeps its address from the file name as `slug`.
 */
function swapFields(mainText, translatedText, name) {
  const isMarkdown = name.endsWith('.md')
  const main = fieldBlocks(mainText, isMarkdown)
  const translated = fieldBlocks(translatedText, isMarkdown)
  if (!textTypes.includes(name.split('.').at(-1)) || !main || !translated) return [mainText, translatedText]
  const own = new Set(translated.blocks.map((b) => b.key))
  const moved = main.blocks.filter((b) => b.key !== undefined && !own.has(b.key))
  let kept = main.blocks.filter((b) => !moved.includes(b))
  let theirs = translated.blocks
  for (const block of theirs) {
    const mine = block.key === undefined ? undefined : kept.find((b) => b.key === block.key)
    const swapped = mine && swapNested(mine, block, name)
    if (!swapped) continue
    kept = kept.map((b) => (b === mine ? swapped.main : b))
    theirs = theirs.map((b) => (b === block ? swapped.translated : b))
  }
  if (own.has('slug') && !main.blocks.some((b) => b.key === 'slug')) {
    kept.push({ key: 'slug', lines: [`slug: ${name.split('/').at(-1).split('.').at(-2)}`] })
  }
  return [main.join(kept), translated.join([...theirs, ...moved])]
}

/** The locale suffix of a content path (`1.about.de.md` → `de`), if it is one of `locales`. */
function suffixOf(name, locales) {
  const parts = name.split('.')
  return parts.length > 2 && locales.includes(parts.at(-2)) ? parts.at(-2) : undefined
}
const withSuffix = (path, locale) => path.replace(/(\.[^./]+)$/, `.${locale}$1`)

/**
 * Keeps the languages `chosen` (a subset of the template's `authored` locales; the first is the new main language) and
 * removes the others: their content files, their message files (`i18n/<locale>.json` and `i18n/<folder>/<locale>.json`),
 * and their entries in the locale maps: every map in `app/app.config.ts`, and `languages`, `route`, `pages` and
 * `entries` in `ginko.config.ts` (a path map keeps its map form; a string path is the same in every language and stays).
 * The labels in `ginko.config.ts` and `app/bricks/` keep the site's languages (pruneLabels). The `locales` list in
 * `ginko.config.ts` becomes `chosen`.
 * When the main language changes, the main files (no suffix) and the new main language's files (`.<locale>.md`) swap
 * names; a file without a translation stays as it is.
 * Contract for templates: URL prefixes derive from the locales list in code, so the swap needs no route edits, and
 * `app/app.config.ts` holds only locale maps (route slugs, texts per language), no other object
 * keyed by a language code.
 */
export function pruneLocales(dir, authored, chosen) {
  const unknown = chosen.filter((locale) => !authored.includes(locale))
  if (unknown.length) throw new Error(`Unknown locale ${unknown.map((l) => `"${l}"`).join(', ')}. This template has: ${authored.join(', ')}.`)
  const dropped = authored.filter((locale) => !chosen.includes(locale))
  const [main] = chosen
  const [authoredMain] = authored
  const content = join(dir, 'content')
  const files = existsSync(content) ? readdirSync(content, { recursive: true }).map(String).filter((name) => statSync(join(content, name)).isFile()) : []
  for (const name of files) {
    if (dropped.includes(suffixOf(name, authored))) rmSync(join(content, name))
  }
  if (main !== authoredMain) {
    for (const name of files) {
      if (suffixOf(name, authored) || !existsSync(join(content, name))) continue
      const translation = join(content, withSuffix(name, main))
      if (!existsSync(translation)) continue
      const [mainText, translated] = swapFields(readFileSync(join(content, name), 'utf8'), readFileSync(translation, 'utf8'), name)
      writeFileSync(join(content, name), mainText)
      writeFileSync(translation, translated)
      if (chosen.includes(authoredMain)) renameSync(join(content, name), join(content, withSuffix(name, authoredMain)))
      else rmSync(join(content, name))
      renameSync(translation, join(content, name))
    }
  }
  const messages = join(dir, 'i18n')
  for (const name of existsSync(messages) ? readdirSync(messages, { recursive: true }).map(String) : []) {
    if (dropped.some((locale) => name.split(/[\\/]/).at(-1) === `${locale}.json`)) rmSync(join(messages, name))
  }
  const list = join(dir, 'ginko.config.ts')
  if (!existsSync(list) || !/\blocales\s*[:=]\s*\[/.test(readFileSync(list, 'utf8'))) throw new Error('The template names no locales list (`locales: [...]` or `const locales = [...]`) in ginko.config.ts.')
  const withoutDropped = (source) => dropped.reduce(pruneMaps, source)
  const edit = (file, change) => {
    const path = join(dir, file)
    if (!existsSync(path)) return
    let source = change(readFileSync(path, 'utf8'))
    if (path === list) source = source.replace(/(\blocales\s*[:=]\s*\[)[^\]]*(\])/, (_, open, close) => `${open}${chosen.map((l) => `'${l}'`).join(', ')}${close}`)
    writeFileSync(path, source)
  }
  edit('app/app.config.ts', withoutDropped)
  edit('ginko.config.ts', (source) => editConfig(source, withoutDropped, (rest) => pruneLabels(rest, chosen)))
  const bricks = join(dir, 'app/bricks')
  for (const name of existsSync(bricks) ? readdirSync(bricks, { recursive: true }).map(String) : []) {
    if (name.endsWith('.ts')) edit(join('app/bricks', name), (source) => pruneLabels(source, chosen))
  }
  pruneNote(dir, authored, dropped, withoutDropped)
}

/**
 * The note of `ginko add` (ginko.features.json, written by build.mjs for all the template's languages) for the kept
 * languages: the files of dropped languages leave it, and its config lines lose the dropped entries as the config did,
 * so `ginko remove` finds them as written. The paths stay the feature's own, also after a change of the main language.
 */
function pruneNote(dir, authored, dropped, withoutDropped) {
  const path = join(dir, 'ginko.features.json')
  if (!existsSync(path) || !dropped.length) return
  const note = JSON.parse(readFileSync(path, 'utf8'))
  const droppedFile = (file) =>
    (file.startsWith('content/') && dropped.includes(suffixOf(file.split('/').at(-1), authored))) ||
    (file.startsWith('i18n/') && dropped.some((locale) => file.split('/').at(-1) === `${locale}.json`))
  for (const feature of Object.values(note)) {
    feature.files = Object.fromEntries(Object.entries(feature.files).filter(([file]) => !droppedFile(file)))
    feature.config = feature.config.map((line) => (line.startsWith('import ') ? line : withoutDropped(line)))
  }
  writeFileSync(path, `${JSON.stringify(note, null, 2)}\n`)
}
