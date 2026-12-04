// HTTP client for the platform's release routes (SPEC 5.1 step 2 and 5). The fetch is injected,
// so tests route it into convex-test. The push key is sent only as a bearer header, never printed.
import { randomUUID } from 'node:crypto'
import type { Change, Json, Schema } from '../core/index.ts'
import { CliError, isObject, parseExport, parseReleaseState, type ExportAnswer, type ExportEntry, type ReleaseState, type Write } from './model.ts'

/** A platform answer with an error: code and German message from the platform (SPEC 11). */
export class PlatformError extends Error {
  readonly code: string
  readonly status: number
  readonly details: unknown

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message)
    this.code = code
    this.status = status
    this.details = details
  }
}

export interface ReleaseBody {
  site: string
  commit: string
  expectedSchemaRev: number
  expectedContentRev: number
  schema: Schema
  writes: Write[]
}

export interface Platform {
  state(site: string): Promise<ReleaseState>
  release(body: ReleaseBody): Promise<{ schemaRev: number; contentRev: number }>
  /** GET /export (SPEC 9, 12): everything of the site, with signed file URLs. Needs scope export or pull. */
  exportSite(site: string): Promise<ExportAnswer>
  /** GET /pull (spec 5.6). Needs scope pull. */
  pull(site: string): Promise<PullAnswer>
  /** POST /push: at most 25 entries, each written whole or refused. Needs scope push. */
  push(site: string, items: PushItem[]): Promise<PushOutcome[]>
  /** POST /push/upload: a file into the Files library; the answer is its upload id, ready once `uploadStatus` says so. */
  upload(site: string, name: string, mime: string, bytes: Uint8Array): Promise<string>
  uploadStatus(site: string, upload: string): Promise<'processing' | 'ready' | 'failed' | 'missing'>
  /** POST /push/focus: an image's focus point, or null to clear it. */
  focus(site: string, upload: string, focus: { x: number; y: number } | null): Promise<void>
}

/**
 * One entry of a push (the platform's `pushItem`): `rev` for an entry the pull saw, none for a new one; every other key
 * only when the files changed it since the pull. Values in storage form: files as upload ids, refs as `<brick>/<name>`.
 */
export interface PushItem {
  brick: string
  name: string
  rev?: number
  fields?: Record<string, Json>
  state?: { draft?: true; publishAt?: number }
  after?: string | null
  redirectFrom?: string[]
  changes?: Change[]
  /** Per language the leaves (print paths) whose outdated translation a file's removed `$outdated` mark confirms. */
  confirm?: { locale: string; leaves: string[] }[]
  remove?: true
  /** `--propose`: the writes ask for a yes in the Studio (one proposal per entry and language). */
  propose?: true
}

export type PushRefusal = 'changed' | 'pending' | 'proposal' | 'gone' | 'exists' | 'inTrash' | 'repository' | 'unknownBrick'
export type PushOutcome = { brick: string; name: string } & (
  | { status: 'sent'; id: string; rev: number }
  | { status: 'proposed'; id: string; rev: number; proposals: number }
  | { status: 'refused'; reason: PushRefusal }
  | { status: 'failed'; message: string; code?: string })

/** One entry of GET /pull: the export's, with its state and what files carry beyond the export. */
export interface PullEntry extends ExportEntry {
  state?: 'draft' | 'live'
  publishAt?: number
  /** Old paths (`$redirectFrom`). */
  redirectFrom?: string[]
  /** A push would be refused: unpublished changes, an open proposal. */
  pending?: true
  proposal?: true
}

/**
 * One file of GET /pull. `sha256` is the hash of the bytes at `url`, and only those: the original where the Studio still
 * stores it (`original`), else absent. `originalSha256` is the hash of the file as it was uploaded when `url` serves the
 * Studio's processed copy instead: it finds that original in public/ or names it on a push, and checks no download.
 */
export interface PullFile extends PullAnswerFile {
  originalSha256?: string
}
type PullAnswerFile = ExportAnswer['files'][number]

/** GET /pull (`ginko pull`): the export with each file's original bytes where they are still stored, and per entry the marks above. */
export interface PullAnswer extends Omit<ExportAnswer, 'entries' | 'files'> {
  entries: PullEntry[]
  files: PullFile[]
}

export interface PlatformOptions {
  /** Base URL of the platform, e.g. https://platform.example */
  url: string
  key: string
  fetch: (input: string, init?: RequestInit) => Promise<Response>
}

/** The push key format `ginko_<site>_<32>` (same as the platform issues it); group 1 is the site. */
export const PUSH_KEY_FORMAT = /^ginko_([a-z][a-z0-9-]{1,40})_[a-z0-9]{32}$/
/** Deadlines of one platform call, counting the reading of the body: GET 30 s, release POST 60 s. */
const READ_TIMEOUT_MS = 30_000
const WRITE_TIMEOUT_MS = 60_000
const UNKNOWN_OUTCOME = 'It is unknown whether the release arrived. The same commit can run again without risk.'
const UNKNOWN_PUSH = 'It is unknown which entries arrived: ginko diff shows what the Studio has now.'

/**
 * The discovery document of a Studio (GET, public, no key): `{ backend, version }`. The CLI sends releases to the
 * backend's HTTP address; a person only knows the Studio's. An address without the document (a `.convex.site` address,
 * an older Studio) is the backend itself.
 */
export const DISCOVERY_PATH = '/.well-known/ginko-platform'
const DISCOVERY_TIMEOUT_MS = 10_000

export interface Discovery {
  /** Where the release routes answer. */
  backend: string
  /** The platform's Ginko version, when the document gives one. */
  version?: string
}

/** Resolves GINKO_PLATFORM once. The push key is not sent: the document is public. */
export async function discoverPlatform(url: string, fetch: PlatformOptions['fetch']): Promise<Discovery> {
  const base = url.replace(/\/+$/, '')
  let body: unknown
  try {
    const response = await fetch(`${base}${DISCOVERY_PATH}`, { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS) })
    if (!response.ok) return { backend: base }
    body = JSON.parse(await response.text())
  } catch {
    // Unreachable, slow or not JSON: the address is the backend; the release call then says what is wrong.
    return { backend: base }
  }
  if (!isObject(body) || typeof body.backend !== 'string') return { backend: base }
  try {
    checkPlatformUrl(body.backend)
  } catch {
    throw new CliError(`The Studio at GINKO_PLATFORM names a backend address that is not https:// (${DISCOVERY_PATH}).`, 'USAGE')
  }
  return { backend: body.backend.replace(/\/+$/, ''), ...(typeof body.version === 'string' ? { version: body.version } : {}) }
}

/** major.minor of a version, or undefined when it is missing, not semver, or 0.0.0 (a monorepo build: unknown). */
function minorOf(version: string | undefined): [number, number] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? '')
  if (!match || (match[1] === '0' && match[2] === '0' && match[3] === '0')) return undefined
  return [Number(match[1]), Number(match[2])]
}

/**
 * One sentence when the platform runs an older minor than the site's Ginko: the platform must be the same or newer, and
 * a release that uses something new is rejected by an older platform. A warning, never a refusal (a client site's
 * deploy must not stop because its CMS is one release behind). Undefined when either version is unknown.
 */
export function versionNote(platformVersion: string | undefined, siteVersion: string): string | undefined {
  const platform = minorOf(platformVersion)
  const site = minorOf(siteVersion)
  if (!platform || !site) return undefined
  const older = platform[0] < site[0] || (platform[0] === site[0] && platform[1] < site[1])
  return older ? `This platform runs Ginko ${platformVersion}; the site uses ${siteVersion}. Update the platform first if the release is rejected.` : undefined
}

/** Plain http only for the machine itself; the push key must not travel unencrypted. */
export function checkPlatformUrl(url: string): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new CliError('GINKO_PLATFORM is not a valid URL.', 'USAGE')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) {
    throw new CliError('GINKO_PLATFORM must start with https:// (http:// only for localhost, 127.0.0.1 and [::1]).', 'USAGE')
  }
}

export function createPlatform(options: PlatformOptions): Platform {
  checkPlatformUrl(options.url)
  const key = options.key.trim()
  // Checked before any request, and the value is never part of the message: it may be a real key with a typo.
  if (!PUSH_KEY_FORMAT.test(key)) throw new CliError('GINKO_KEY is not a valid push key (expected: ginko_<site>_<32 characters a-z0-9>).', 'USAGE')
  const base = options.url.replace(/\/+$/, '')

  // Messages here are fixed English text. Raw fetch errors are not passed on: they can quote header values.
  async function call(path: string, init: RequestInit = {}, deadlineMs = READ_TIMEOUT_MS, note = ''): Promise<unknown> {
    const signal = AbortSignal.timeout(deadlineMs)
    const after = note ? ` ${note}` : ''
    let response: Response
    try {
      response = await options.fetch(`${base}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${key}`, ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
        // A redirect would re-send the key or the release body to another address.
        redirect: 'manual',
        signal,
      })
    } catch {
      throw new CliError(signal.aborted ? timeoutMessage(deadlineMs, note) : 'The platform is not reachable. Check GINKO_PLATFORM and your network.', 'UNAVAILABLE')
    }
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      throw new CliError('The platform redirects; check GINKO_PLATFORM.', 'USAGE')
    }
    let text: string
    try {
      text = await response.text()
    } catch {
      throw new CliError(signal.aborted ? timeoutMessage(deadlineMs, note) : `The connection to the platform broke while reading the response.${after}`, 'UNAVAILABLE')
    }
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    if (!response.ok) {
      const error = isObject(body) ? body : {}
      // The platform names its own 404s (SITE_NOT_FOUND …). A 404 without a code comes from another server at that address.
      if (response.status === 404 && typeof error.code !== 'string') {
        throw new CliError('No Ginko platform answers at this address (HTTP 404); check GINKO_PLATFORM.', 'USAGE')
      }
      throw new PlatformError(
        typeof error.code === 'string' ? error.code : `HTTP_${response.status}`,
        typeof error.message === 'string' ? error.message.replaceAll(key, '…') : `The platform responded with HTTP ${response.status}.`,
        response.status,
        error.details,
      )
    }
    return body
  }

  function timeoutMessage(deadlineMs: number, note: string): string {
    return `The platform did not respond within ${deadlineMs / 1000} s.${note ? ` ${note}` : ''}`
  }

  return {
    async state(site) {
      return parseReleaseState(await call(`/release/state?site=${encodeURIComponent(site)}`))
    },
    async release(body) {
      const answer = await call('/release', { method: 'POST', body: JSON.stringify(body) }, WRITE_TIMEOUT_MS, UNKNOWN_OUTCOME)
      if (!isObject(answer) || typeof answer.schemaRev !== 'number' || typeof answer.contentRev !== 'number') {
        throw new CliError(`The platform did not send a valid response to the release. ${UNKNOWN_OUTCOME}`, 'UNAVAILABLE')
      }
      return { schemaRev: answer.schemaRev, contentRev: answer.contentRev }
    },
    async exportSite(site) {
      return parseExport(await call(`/export?site=${encodeURIComponent(site)}`), 'url', 'The platform did not return a valid export.')
    },
    async pull(site) {
      return parseExport(await call(`/pull?site=${encodeURIComponent(site)}`), 'url', 'The platform did not return a valid pull.') as PullAnswer
    },
    async push(site, items) {
      const answer = await call('/push', { method: 'POST', body: JSON.stringify({ site, opId: randomUUID(), items }) }, WRITE_TIMEOUT_MS, UNKNOWN_PUSH)
      if (!isObject(answer) || !Array.isArray(answer.results) || answer.results.length !== items.length) throw new CliError(`The platform did not send a valid response to the push. ${UNKNOWN_PUSH}`, 'UNAVAILABLE')
      return answer.results as PushOutcome[]
    },
    async upload(site, name, mime, bytes) {
      const answer = await call(`/push/upload?site=${encodeURIComponent(site)}&name=${encodeURIComponent(name)}`, { method: 'POST', body: bytes as BodyInit, headers: { 'content-type': mime } }, WRITE_TIMEOUT_MS)
      if (!isObject(answer) || typeof answer.upload !== 'string') throw new CliError(`The platform did not send a valid response to the upload of ${name}.`, 'UNAVAILABLE')
      return answer.upload
    },
    async uploadStatus(site, upload) {
      const answer = await call(`/push/upload?site=${encodeURIComponent(site)}&upload=${encodeURIComponent(upload)}`)
      return isObject(answer) && typeof answer.status === 'string' ? answer.status as 'processing' | 'ready' | 'failed' | 'missing' : 'missing'
    },
    async focus(site, upload, focus) {
      await call('/push/focus', { method: 'POST', body: JSON.stringify({ site, upload, focus }) })
    },
  }
}
