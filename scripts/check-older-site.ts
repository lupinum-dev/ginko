// `pnpm check:older-site`: the platform of this checkout serves a website that still runs the previous published minor of
// Ginko (D202 in internals/decisions.md). The website's side comes from npm, never from this checkout.
//
// 1. Picks the version (`siteVersion`), creates a site from that version's blog template with the published create-ginko,
//    pins its @lupinum packages to that version and installs with npm, in a folder outside this repository. Every other
//    package is as it was one day after that version: a new Nuxt that breaks a published version is no fault of this
//    checkout, and nobody could repair it here.
// 2. Starts this checkout's platform: a fresh local Convex backend (the state of an earlier one is set aside and put
//    back, scripts/lib/runs.ts) and the Studio. Signs in, creates the site and a publishing key on its Team page.
// 3. The site's own `ginko check`, `ginko release` and `ginko push` move its model, entries and photos to the platform.
// 4. Builds the site with all content from the platform (GINKO_CONTENT=platform) and serves the build. In Chromium: a
//    post's page shows its title and its photo, the Studio's preview shows a title that is not saved, and after "publish"
//    and "Update website now" every page of the website proves the new revision to the platform.
//
// Red after a change of the bundle or schema format, of a route or of a preview message: keep the old answer beside the
// new one. Do not edit this check to make it pass.
// Takes one heavy-run slot; GINKO_NO_LOAD_WAIT=1 skips the load wait (CI). Logs and a screenshot of a failure:
// GINKO_OLDER_SITE_LOGS, else a temp folder.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, type Page } from '@playwright/test'
import { publishNow, signIn } from '../apps/platform/e2e/local.ts'
import { backendAt, confirmLocal, connectLocal, knownTargetError, prepareLocalBackend, readDeploymentTarget, targetEnv } from '../packages/ginko/src/cli/local.ts'
import { answers, busyPorts, CONVEX_READY, heavyLock, recoverCrashedRun, startReady, startSession, waitFor, waitForCalm } from './lib/runs.ts'
import { nextVersion } from './templates.ts'

/** The first minor the promise covers. 0.18 loads bundle format 3; those sites move with their first release (D189). */
const FIRST = [0, 19]
const compare = (a: readonly number[], b: readonly number[]) => a[0]! - b[0]! || a[1]! - b[1]! || (a[2] ?? 0) - (b[2] ?? 0)

/**
 * The published version the website runs: the newest patch of the last minor before the minor of `next` (the version this
 * checkout will be released as). Without such a minor since `FIRST`, the newest patch of `next`'s own minor.
 */
export function siteVersion(published: readonly string[], next: string): string {
  const own = next.split('.').slice(0, 2).map(Number)
  const versions = published.filter((version) => /^\d+\.\d+\.\d+$/.test(version)).map((version) => version.split('.').map(Number)).sort(compare)
    .filter((version) => compare(version.slice(0, 2), FIRST) >= 0 && compare(version.slice(0, 2), own) <= 0)
  const version = versions.findLast((v) => compare(v.slice(0, 2), own) < 0) ?? versions.at(-1)
  if (!version) throw new Error(`npm has no released version from ${FIRST.join('.')} up to ${next}.`)
  return version.join('.')
}

const NAME = 'check:older-site'
const root = join(import.meta.dirname, '..')
const server = 'packages/ginko-server'
// Not the ports of `pnpm dev`, so the check runs beside a local platform's Studio and site. Below 32768: Linux gives the
// ports above to outgoing connections, and the installs before leave many of them.
const PORTS = { site: 31100, studio: 31101, convex: 31102, convexSite: 31103 }
const SITE = `http://localhost:${PORTS.site}`
const STUDIO = `http://localhost:${PORTS.studio}`
const SLUG = 'older-site'
const NEW_TITLE = 'A title from the Studio'
const TIMEOUT_MS = 25 * 60_000

/** A post of the template that is online and has a photo: its title and the name of its file. */
function postWithPhoto(site: string): { title: string; name: string } {
  const dir = join(site, 'content/posts')
  for (const file of readdirSync(dir).filter((name) => /^[^.]+\.md$/.test(name)).sort()) {
    const head = readFileSync(join(dir, file), 'utf8').split('---')[1] ?? ''
    const title = /^title: "(.+)"$/m.exec(head)?.[1]
    if (title && /^image:/m.test(head) && !/^\$(draft|publishAt):/m.test(head)) return { title, name: file.slice(0, -'.md'.length) }
  }
  throw new Error(`No post with a photo in ${dir}: this check needs one.`)
}

async function main() {
  await heavyLock(`pnpm ${NAME}`)
  await waitForCalm()
  if (process.env.CONVEX_DEPLOY_KEY) throw new Error('CONVEX_DEPLOY_KEY is set: this check writes data and runs against the local backend only.')
  const active = await recoverCrashedRun()
  if (active) throw new Error(active)
  const backendDir = backendAt(join(root, server), NAME)
  const early = knownTargetError(readDeploymentTarget(backendDir), NAME)
  if (early) throw new Error(early)
  const busy = await busyPorts(Object.values(PORTS))
  if (busy.length) throw new Error(`Port ${busy.join(', ')} is in use. Stop what runs there and run again.`)

  const current = (JSON.parse(readFileSync(join(root, 'packages/ginko/package.json'), 'utf8')) as { version: string }).version
  const next = nextVersion(root) ?? current
  const npm = JSON.parse(execFileSync('npm', ['view', '@lupinum/ginko', 'versions', 'time', '--json'], { encoding: 'utf8' })) as { versions: string[]; time: Record<string, string> }
  const version = siteVersion(npm.versions, next)
  const before = new Date(Date.parse(npm.time[version]!) + 24 * 60 * 60_000).toISOString()
  const logs = process.env.GINKO_OLDER_SITE_LOGS ?? mkdtempSync(join(tmpdir(), 'ginko-older-site-logs-'))
  mkdirSync(logs, { recursive: true })
  const work = mkdtempSync(join(tmpdir(), 'ginko-older-site-'))
  const site = join(work, SLUG)
  console.log(`${NAME}: a website on Ginko ${version} (npm) against the platform of this checkout (${current}, next release ${next}). Logs: ${logs}`)

  const session = startSession({
    name: `pnpm ${NAME}`, base: root, scratch: [work], logs, timeoutMs: TIMEOUT_MS,
    // `convex dev` rewrites _generated and, in agent mode, writes its two notes for agents.
    touched: ['.convex', '.env.local', 'convex/_generated', 'AGENTS.md', 'CLAUDE.md'].map((entry) => `${server}/${entry}`),
    fresh: [`${server}/.convex`, `${server}/.env.local`],
  })
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
    const started = Date.now()
    try {
      const result = await run()
      console.log(`PASS ${name} (${Math.round((Date.now() - started) / 1000)} s)`)
      return result
    } catch (error) {
      console.error(`FAIL ${name}`)
      throw error
    }
  }
  /** Runs a command to its end with its output in `<logs>/<label>.log`; returns the output. */
  const command = async (label: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) => {
    const child = session.start(label, cmd, args, cwd, env)
    const code = await new Promise<number | null>((done) => { child.once('close', done); child.once('error', () => done(null)) })
    const output = readFileSync(join(logs, `${label}.log`), 'utf8')
    if (code !== 0) throw new Error(`${cmd} ${args.join(' ')} ended with ${code}:\n${output.trimEnd().split('\n').slice(-30).join('\n')}`)
    return output
  }
  // The key of "Update website now": the platform sends it, and the website sends it back when it loads content.
  const token = randomBytes(32).toString('hex')
  const siteEnv: NodeJS.ProcessEnv = { ...process.env, GINKO_CONTENT: 'platform', NUXT_GINKO_REVALIDATE_TOKEN: token, NUXT_PUBLIC_SITE_URL: SITE, NUXT_PUBLIC_GINKO_PLATFORM: STUDIO }
  let page: Page | undefined
  try {
    await step(`a new site from create-ginko@${version} installs`, async () => {
      await command('create', 'npm', ['exec', '--yes', '--', `create-ginko@${version}`, SLUG, '--template', 'blog'], work)
      const path = join(site, 'package.json')
      const pkg = JSON.parse(readFileSync(path, 'utf8')) as { dependencies: Record<string, string> }
      for (const name of Object.keys(pkg.dependencies)) if (name.startsWith('@lupinum/ginko')) pkg.dependencies[name] = version
      writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`)
      // The build would download the fonts from Google: one failed download fails it, and fonts say nothing about the platform.
      const config = join(site, 'nuxt.config.ts')
      writeFileSync(config, readFileSync(config, 'utf8').replace(/^\s*'@nuxt\/fonts',\n/m, ''))
      await command('install', 'npm', ['install', `--before=${before}`, '--no-audit', '--no-fund', '--loglevel=error'], site)
      const installed = (JSON.parse(readFileSync(join(site, 'node_modules/@lupinum/ginko/package.json'), 'utf8')) as { version: string }).version
      if (installed !== version) throw new Error(`npm installed @lupinum/ginko ${installed}, not ${version}.`)
    })
    const post = postWithPhoto(site)

    const admin = await step('the local backend starts', async () => {
      await startReady('The local Convex backend', () => {
        let ready = false
        const args = ['convex', 'dev', '--local-cloud-port', String(PORTS.convex), '--local-site-port', String(PORTS.convexSite)]
        const child = session.start('convex', 'npx', args, backendDir, { ...process.env, CONVEX_AGENT_MODE: 'anonymous' }, (line) => { if (CONVEX_READY.test(line)) ready = true })
        return { child, ready: () => ready }
      }, 300, join(logs, 'convex.log'))
      // Before prepareLocalBackend, which keeps a value that is set: sign-in works only at the Studio's own address.
      await session.run('npx', ['convex', 'env', 'set', 'SITE_URL', STUDIO], backendDir, targetEnv(confirmLocal(backendDir, NAME)))
      const email = await prepareLocalBackend(backendDir, NAME, () => {}, session.run)
      const convex = connectLocal(backendDir, NAME, session.run)
      await convex('sites:bootstrap', { slug: SLUG, name: 'Older site', url: SITE })
      await convex('sites:setRefreshToken', { slug: SLUG, token })
      return email
    })
    await step('the Studio starts', async () => {
      const studio = session.start('studio', 'pnpm', ['exec', 'nuxt', 'dev', '--port', String(PORTS.studio), '--dotenv', '../../packages/ginko-server/.env.local'], join(root, 'apps/platform'), { ...process.env, NUXT_IGNORE_LOCK: '1' })
      await waitFor('The Studio', answers(`${STUDIO}/login`), 300, studio, join(logs, 'studio.log'))
    })

    // Playwright's own answer to Ctrl-C ends this process before the session has stopped the servers and put the state back.
    const browser = await chromium.launch({ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false })
    // German, as the platform e2e: `signIn` reads the German sign-in page.
    page = await browser.newPage({ baseURL: STUDIO, locale: 'de-DE', viewport: { width: 1440, height: 900 } })
    // The Studio runs in dev mode and compiles a page on its first request.
    page.setDefaultTimeout(120_000)
    const studio = page
    const key = await step('the admin signs in and makes a key for the website', async () => {
      await signIn(studio, admin)
      await studio.goto(`/s/${SLUG}/team`, { waitUntil: 'networkidle' })
      await studio.getByRole('button', { name: 'Neuer Schlüssel' }).click()
      await studio.getByRole('radio', { name: 'Veröffentlichen, sichern und Inhalte schreiben' }).click()
      await studio.getByRole('button', { name: 'Schlüssel erstellen' }).click()
      const shown = studio.getByText(/^ginko_older-site_[a-z0-9]{32}$/)
      return (await shown.textContent())!.trim()
    })

    await step('the website\'s ginko check, release and push', async () => {
      const git = (...args: string[]) => session.run('git', ['-c', 'user.name=check', '-c', 'user.email=check@example.test', '-c', 'commit.gpgsign=false', ...args], site)
      await git('init', '-q', '-b', 'main')
      await git('add', '.')
      await git('commit', '-q', '-m', 'site')
      const env = { ...siteEnv, GINKO_PLATFORM: STUDIO, GINKO_KEY: key, GINKO_REMOTE: '.', GINKO_COMMIT: (await git('rev-parse', 'HEAD')).trim() }
      const ginko = (label: string, ...args: string[]) => command(label, join(site, 'node_modules/.bin/ginko'), args, site, env)
      await ginko('check', 'check')
      const released = await ginko('release', 'release')
      if (!released.includes('"deploy":true')) throw new Error(`ginko release released nothing:\n${released}`)
      await ginko('push', 'push', '--all', '--yes')
    })

    await step('the website builds and answers', async () => {
      await command('build', 'npm', ['run', 'build'], site, siteEnv)
      const app = session.start('site', 'node', ['.output/server/index.mjs'], site, { ...siteEnv, PORT: String(PORTS.site) })
      await waitFor('The website', answers(`${SITE}/`), 60, app, join(logs, 'site.log'))
    })
    await step('a page shows its content and its photo', async () => {
      const visitor = await browser.newPage()
      await visitor.goto(`${SITE}/posts/${post.name}`)
      await expect(visitor.getByRole('heading', { level: 1, name: post.title })).toBeVisible()
      // Through the website's own file address, which asks the platform; not a file of the site's public folder.
      const photo = visitor.locator('main img[src*="/__ginko/file/"]').first()
      await photo.scrollIntoViewIfNeeded()
      await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(0)
      await visitor.close()
    })
    await step('the Studio\'s preview shows a title that is not saved', async () => {
      await studio.goto(`/s/${SLUG}/all/posts`, { waitUntil: 'networkidle' })
      await studio.getByRole('link', { name: post.title }).first().click()
      await studio.getByLabel('Titel', { exact: true }).fill(NEW_TITLE)
      await studio.getByRole('button', { name: 'Vorschau', exact: true }).click()
      const preview = studio.frameLocator('iframe[title="Vorschau der Website"]')
      await expect(preview.getByRole('heading', { level: 1, name: NEW_TITLE })).toBeVisible({ timeout: 30_000 })
    })
    await step('"publish" and "Update website now" reach the website', async () => {
      await publishNow(studio)
      await studio.getByRole('button', { name: 'Konto', exact: true }).click()
      await studio.getByRole('menuitem', { name: 'Website jetzt aktualisieren' }).click()
      // Only when every page answered with the revision the platform asked for (convex/refresh.ts).
      await expect(studio.getByText('Die Website ist auf dem neuesten Stand.')).toBeVisible({ timeout: 60_000 })
      const visitor = await browser.newPage()
      await visitor.goto(`${SITE}/posts/${post.name}`)
      await expect(visitor.getByRole('heading', { level: 1, name: NEW_TITLE })).toBeVisible()
      await visitor.close()
    })
    await browser.close()
  } catch (error) {
    await page?.screenshot({ path: join(logs, 'studio.png') }).catch(() => {})
    throw error
  } finally {
    await session.finish()
  }
  console.log(`OK ${NAME}: a website on Ginko ${version} releases to this platform, shows its content and photos, has a preview and gets what is published.`)
}

if (import.meta.main) {
  // Exits also with a browser left open after a failure.
  await main().then(() => process.exit(0), (error: unknown) => {
    console.error(`pnpm ${NAME}: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  })
}
