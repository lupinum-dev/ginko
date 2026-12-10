import type { ModelProblem } from '../core/model-problems.ts'

// The records of `ginko check` (V2 5.11): every message it prints is one record, and the JSON line on stdout carries
// them, so a tool or an agent reads the place and the kind of a problem without parsing the human text on stderr.

export type Severity = 'error' | 'warning' | 'note'

export interface Problem {
  /** The kind of problem. */
  code: string
  severity: Severity
  /** The file, relative to the site root with forward slashes (`content/pages/1.about.md`, `ginko.config.ts`). Left out where no file exists. */
  file?: string
  /** 1-based line in `file`, only where it is exact. */
  line?: number
  /** The field path in the entry or the config (`price`, `roles.kitchen.alone`). */
  path?: string
  message: string
  /** The way to fix it, where one is known. */
  fix?: string
}

/**
 * A config or schema problem as `siteProblems` and `defineSite` write it: `<path>: <text>`, the path a dotted name
 * without spaces. `i18n/studio/de.json: …` names a file, not a path. A message without such a prefix keeps its text whole.
 */
export function modelProblem(problem: ModelProblem, file: string): Problem {
  const { code } = problem
  const match = /^([^\s:“”"]+): (.+)$/s.exec(problem.message)
  if (!match) return { code, severity: 'error', file, message: problem.message }
  const [, prefix = '', message = ''] = match
  if (prefix.includes('/')) return { code, severity: 'error', file: prefix, message }
  return { code, severity: 'error', file, path: prefix, message }
}

/**
 * The 1-based line of a front-matter key in a content file: the key of `path`'s first segment, at the start of a
 * line of the front matter (`.md`) or of the file (`.yml`, `.yaml`). Undefined for any other file, or when the key is
 * not written there (the body, a field from the main file): never a guess.
 */
export function lineOfKey(text: string, file: string, path: string): number | undefined {
  const key = path.split('.')[0]!
  const lines = text.split(/\r?\n/)
  let from = 0
  let to = lines.length
  if (file.endsWith('.md')) {
    if (lines[0]?.trim() !== '---') return undefined
    const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---')
    if (end < 0) return undefined
    from = 1
    to = end
  } else if (!file.endsWith('.yml') && !file.endsWith('.yaml')) return undefined
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^(?:${escaped}|"${escaped}"|'${escaped}')\\s*:`)
  for (let i = from; i < to; i++) if (pattern.test(lines[i]!)) return i + 1
  return undefined
}
