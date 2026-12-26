// The CLI's export and import against convex-test backends: one stands for production, a second one for the platform that
// gets the backup.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeFunctionReference } from 'convex/server'
import { exportSite } from '../../../packages/ginko/src/cli/export.ts'
import type { Runner } from '../../../packages/ginko/src/cli/local.ts'
import { createPlatform } from '../../../packages/ginko/src/cli/platform.ts'
import { api } from '../convex/_generated/api'
import type { setup } from './setup'

export type Setup = Awaited<ReturnType<typeof setup>>

export const PLATFORM = 'https://platform.test'
export const STORAGE = 'https://some-deployment.convex.cloud/api/storage/'

const dirs: string[] = []
export const removeTempDirs = async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }) }
export async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'ginko-backup-test-'))
  dirs.push(dir)
  return dir
}

export async function pushKey(s: Setup, scopes: ('release' | 'pull' | 'check' | 'export')[], who: 'owner' | 'stranger' = 'owner') {
  const site = who === 'owner' ? 'restaurant' : 'andere'
  return (await s.as[who].mutation(api.release.createPushKey, { site, label: 'Sicherung', scopes })).key
}

/** The fetch of the CLI: the platform's routes and the signed storage URLs of a backend. */
export function fetchOf(s: Setup) {
  return async (input: string, init?: RequestInit) => {
    if (input.startsWith(STORAGE)) {
      // convex-test puts the file's SHA-256 into the URL where the real backend puts a signature.
      const sha = input.slice(STORAGE.length)
      const bytes = await s.t.run(async (ctx) => {
        const row = (await ctx.db.system.query('_storage').collect()).find((f) => f.sha256 === sha)
        return row ? (await ctx.storage.get(row._id))?.arrayBuffer() ?? null : null
      })
      return bytes ? new Response(bytes) : new Response(null, { status: 404 })
    }
    const { pathname, search } = new URL(input)
    return s.t.fetch(pathname + search, init)
  }
}

/** The local platform as the CLI sees it: functions by their `convex run` names, storage by upload. */
export function localOf(s: Setup) {
  const calls: string[] = []
  const run: Runner = async (fn, args) => {
    calls.push(fn)
    // `convex run` runs both kinds; convex-test needs to know which one.
    return fn === 'seed:importBatch' ? s.t.action(makeFunctionReference<'action'>(fn), args) : s.t.mutation(makeFunctionReference<'mutation'>(fn), args)
  }
  const upload = (_url: string, bytes: Uint8Array, mime: string) => s.t.run((ctx) => ctx.storage.store(new Blob([bytes], { type: mime })))
  return { run, upload, calls }
}

export async function exportOf(s: Setup, dir: string) {
  const key = await pushKey(s, ['export'])
  const platform = createPlatform({ url: PLATFORM, key, fetch: fetchOf(s) })
  return exportSite({ platform, site: 'restaurant', dir, fetch: (url) => fetchOf(s)(url), log: () => undefined })
}
