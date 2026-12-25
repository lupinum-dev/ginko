// Release gate: the packages work outside this monorepo. Packs every released package and checks its
// manifest, license and publint; creates a site with create-ginko for the plain starter, every preset and every
// template, and a copy of sites/docs, installs them from the tarballs with npm, builds them, checks a few URLs, type-checks
// them and runs the packaged `ginko check`. A second docs site adds the Nuxt SEO modules (@nuxtjs/seo). Every site
// with nuxt-og-image must render its share card. Takes 2–4 minutes (npm install). Run: pnpm check:pack
// `pnpm check:pack --nuxt5` does the same on the Nuxt 5 alpha that the ginko-i18n browser suite pins.
import { exec as execCallback, execSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { workFolder } from './lib/runs.ts'

const root = join(import.meta.dirname, '..')
// The share cards' signing secret, set as a host sets it (create-ginko writes one into .env, which the server does not read).
process.env.NUXT_APP_SECRET ??= randomBytes(32).toString('hex')
// Its own folder and free ports, so several checkouts can run the gate at the same time. The folder goes at the end, also
// when the run fails or is stopped; GINKO_KEEP_WORK=1 keeps it for a look at the sites.
const { path: work } = workFolder('ginko-check-pack-')
const tgz = join(work, 'tgz')
mkdirSync(tgz, { recursive: true })
const run = (cmd: string, cwd: string) => execSync(cmd, { cwd, stdio: 'pipe', encoding: 'utf8' })
// The sites install and build at the same time.
const exec = promisify(execCallback)
const runAsync = (cmd: string, cwd: string) => exec(cmd, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
// Nuxt 5 and what it leaves to the app come from one place, the ginko-i18n test app that runs on it.
const nuxt5Packages: Record<string, string> = JSON.parse(readFileSync(join(root, 'packages/ginko-i18n/browser/apps/n5/package.json'), 'utf8')).dependencies
const nuxt5 = process.argv.includes('--nuxt5') ? nuxt5Packages.nuxt : undefined
const outputOf = (error: unknown) => (error instanceof Error && 'stdout' in error ? `${String(error.stdout)}${String((error as { stderr?: unknown }).stderr ?? '')}` : String(error))

// The packages of the release: the fixed group in .changeset/config.json, the platform packages (server, Studio,
// editor) included. Each is packed and checked here; CI's platform-install job installs and starts the platform from them.
const released: string[] = JSON.parse(readFileSync(join(root, '.changeset/config.json'), 'utf8')).fixed[0]
const dirOf = Object.fromEntries(readdirSync(join(root, 'packages')).map((dir) => [JSON.parse(readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8')).name as string, dir]))
const tarball: Record<string, string> = {}
const failures: string[] = []
for (const name of released) {
  const dir = join(root, 'packages', dirOf[name]!)
  const out = run(`pnpm pack --pack-destination ${tgz}`, dir).trim().split('\n').at(-1)!
  const file = out.startsWith('/') ? out : join(tgz, out)
  tarball[name] = `file:${file}`
  // What npm users get: the license text, and no dependency that only resolves inside this repo.
  const listing = run(`tar -tzf ${file}`, tgz)
  if (!listing.includes('package/LICENSE')) failures.push(`${name}: the tarball has no LICENSE`)
  // `npx ginko add` reads the features from the installed package (scripts/build-features.ts).
  if (name === '@lupinum/ginko') {
    const features = listing.split('\n').filter((line) => /^package\/features\/[^/]+\/feature\.json$/.test(line))
    if (features.length !== readdirSync(join(root, 'templates/_features')).filter((dir) => existsSync(join(root, 'templates/_features', dir, 'feature.json'))).length) failures.push(`${name}: the tarball has ${features.length} features in features/, not every one of templates/_features`)
    else console.log(`${name}: ${features.length} features, ${listing.split('\n').filter((line) => line.startsWith('package/features/')).length} files in features/`)
    // A new site's AGENTS.md points at the guide (scripts/build-guide.ts).
    if (!listing.split('\n').includes('package/guide/index.md')) failures.push(`${name}: the tarball has no guide/index.md`)
  }
  const manifest = JSON.parse(run(`tar -xOzf ${file} package/package.json`, tgz))
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const [dep, range] of Object.entries<string>(manifest[field] ?? {})) {
      if (/^(file|link|workspace|portal):/.test(range)) failures.push(`${name}: ${field}.${dep} is "${range}"`)
    }
  }
  try {
    run(`pnpm exec publint run ${file} --strict`, root)
  } catch (error) {
    failures.push(`${name} publint:\n${error instanceof Error && 'stdout' in error ? String(error.stdout) : String(error)}`)
  }
}

// The core's message catalogs (every language, about 20 kB gzip) are a dist chunk of their own (build.config.ts). A site's
// bundler splits by module, and a dist chunk is one module to it: in a chunk shared with helpers that page code
// imports, the catalogs reached every visitor (vulkanrot on 0.16.0), though only the preview page translates.
// No site in this gate reached them that way, so the dist is checked itself: that chunk exports only messages.ts.
const ginkoDist = join(work, 'ginko-dist')
mkdirSync(ginkoDist)
run(`tar -xzf ${tarball['@lupinum/ginko']!.slice('file:'.length)} -C ${ginkoDist} package/dist`, tgz)
const messageExports = new Set([...readFileSync(join(root, 'packages/ginko/src/core/messages.ts'), 'utf8').matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]))
for (const file of readdirSync(join(ginkoDist, 'package/dist'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.mjs'))) {
  const source = readFileSync(join(ginkoDist, 'package/dist', file), 'utf8')
  // The Markdown renderer uses `comark/utils` too: imported by a module of every page, its code goes to every page. Only
  // the chunk of the inlined math plugin (`findBracketClose`) may import it, apart from Ginko's parser (`headingAnchors`).
  if (/^import .*'comark\/utils'/m.test(source) && (!source.includes('findBracketClose') || source.includes('headingAnchors'))) failures.push(`@lupinum/ginko: dist/${file} imports comark/utils, so sites download the Markdown renderer on every page`)
  if (!source.includes('defineCatalog(')) continue
  const others = [...source.matchAll(/^export \{([^}]*)\}/gm)].flatMap((m) => m[1]!.split(',').map((spec) => spec.trim().split(/\s+as\s+/)[0]!)).filter((name) => !messageExports.has(name))
  if (others.length) failures.push(`@lupinum/ginko: dist/${file} holds the message catalogs together with other code (${others.slice(0, 5).join(', ')}…), so sites download them on every page`)
}

/** Points the Ginko dependencies (also nested ones, via overrides) at the tarballs. */
function useTarballs(siteDir: string, extra: Record<string, string> = {}) {
  const path = join(siteDir, 'package.json')
  const pkg = JSON.parse(readFileSync(path, 'utf8'))
  for (const name of Object.keys(pkg.dependencies ?? {})) if (tarball[name]) pkg.dependencies[name] = tarball[name]
  Object.assign(pkg.dependencies, extra)
  pkg.overrides = Object.fromEntries(Object.entries(tarball).filter(([n]) => n !== 'create-ginko'))
  // `$nuxt` points every nested nuxt (peers of other modules too) at the site's own.
  if (nuxt5) {
    pkg.dependencies.nuxt = nuxt5
    pkg.overrides.nuxt = '$nuxt'
    // What an app needs on Nuxt 5 and not on Nuxt 4: Nuxt no longer brings `nitro` and `vue-router`, and it loads a
    // layer's `nuxt.config.ts` from node_modules only with `jiti` (error NUXT_B5017). Remove a line when the check
    // passes without it; they are on the Nuxt 5 list in internals/migrations.md.
    for (const name of ['nitro', 'vue', 'vue-router']) pkg.dependencies[name] = nuxt5Packages[name]
    pkg.devDependencies = { ...pkg.devDependencies, jiti: '^2.7.0' }
  }
  writeFileSync(path, JSON.stringify(pkg, null, 2))
}

/** Runs one step in a site; a failure becomes a line of the report. */
async function step(siteDir: string, name: string, cmd: string): Promise<string[]> {
  try {
    await runAsync(cmd, siteDir)
    return []
  } catch (error) {
    // The end of the output, not its start: a build fails with its error last (stderr comes after stdout here). The
    // first 2000 characters of a Nuxt build are its progress lines, which hid the error of a failed server build.
    return [`${siteDir} ${name}:\n${outputOf(error).slice(-3000)}`]
  }
}

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return port
}

/** A URL and what its body must match, or a function that returns the problem it finds. */
type Check = [path: string, expect: RegExp | ((body: string) => string | undefined)]

/** Installs and builds a site, serves it and checks the URLs. Then the types from the tarballs (typed
 * composables, not `any`) and, for a create-ginko site, the packaged `ginko check`. */
async function checkSite(siteDir: string, checks: Check[], { ginkoCheck = true } = {}): Promise<string[]> {
  for (const [name, cmd] of [['npm install', 'npm install --no-audit --no-fund --loglevel=error'], ['nuxt build', 'npx nuxt build']] as const) {
    let failed = await step(siteDir, name, cmd)
    // A known flake of rolldown in a Nuxt 5 nightly (1 of 3 builds on 30 Nov 2026): one more build, and only for it.
    if (failed.some((line) => line.includes('Unable to get file name for unknown file'))) {
      console.log(`${siteDir} ${name}: rolldown said "Unable to get file name for unknown file"; building once more`)
      failed = await step(siteDir, name, cmd)
    }
    if (failed.length) return failed
  }
  return [
    ...await serve(siteDir, await freePort(), checks),
    // The starters ship their type checker (vue-tsc) and a `typecheck` script; the docs site has vue-tsc in its devDependencies.
    ...await step(siteDir, 'typecheck', 'npx nuxi typecheck'),
    ...(ginkoCheck ? await step(siteDir, 'ginko check', 'npx ginko check') : []),
  ]
}

/** Whether the server answers within 30 s. A fixed wait of 1.5 s failed the gate on a busy machine. */
async function answers(port: number): Promise<boolean> {
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://localhost:${port}/`).then(() => true, () => false)) return true
    await sleep(500)
  }
  return false
}

const metaContent = (html: string, property: string) =>
  /content="([^"]*)"/.exec(html.match(new RegExp(`<meta[^>]*property="${property}"[^>]*>`))?.[0] ?? '')?.[1]?.replaceAll('&amp;', '&')
const count = (html: string, pattern: RegExp) => html.match(new RegExp(pattern, 'g'))?.length ?? 0

/**
 * The head of a page of the docs site with @nuxtjs/seo: what broke before Ginko handed the modules its data (a page
 * that rendered at all, a `%siteName` or doubled name in the title, a second canonical, a wrong `<html lang>`, a second
 * WebSite node).
 */
const seoHead = (lang: string) => (html: string) => {
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? ''
  const problems = [
    count(html, /<title>/) !== 1 && 'title count',
    (title.includes('%') || title.split('Ginko').length !== 2) && `title "${title}"`,
    count(html, /rel="canonical"/) !== 1 && 'canonical count',
    count(html, /property="og:url"/) !== 1 && 'og:url count',
    !new RegExp(`<html[^>]*lang="${lang}"`).test(html) && 'html lang',
    count(html, /"@type":"WebSite"/) > 1 && 'WebSite twice',
  ].filter(Boolean)
  return problems.length ? problems.join(', ') : undefined
}

/**
 * The core's message catalogs (every language, about 20 kB gzip) belong to the server, the CLI and the Studio. In the
 * built site they reach the browser when a module that page code imports calls a translation at load time. Checked
 * on the scripts the first page loads (entry and module preloads), from the tarballs' dist as sites get it.
 */
async function catalogsInScripts(siteDir: string, port: number, path: string): Promise<string[]> {
  const html = await (await fetch(`http://localhost:${port}${path}`)).text()
  const scripts = [...html.matchAll(/<(?:script[^>]*\ssrc|link[^>]*rel="modulepreload"[^>]*\shref)="([^"]+\.js)"/g)].map((m) => m[1]!)
  const bodies = await Promise.all(scripts.map(async (src) => [src, await (await fetch(`http://localhost:${port}${src}`)).text()] as const))
  // A key of the core catalogs (i18n/<code>.json, issues.unknownBrick): no other code names it.
  return bodies.filter(([, body]) => body.includes('unknownBrick')).map(([src]) => `${siteDir} ${path}: ${src} carries the core message catalogs into the browser`)
}

async function serve(siteDir: string, port: number, checks: Check[]) {
  const server = spawn('node', ['.output/server/index.mjs'], { cwd: siteDir, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' })
  const failures: string[] = []
  try {
    if (!await answers(port)) return [`${siteDir}: the server did not answer within 30 s`]
    for (const [path, expect] of checks) {
      const res = await fetch(`http://localhost:${port}${path}`)
      const body = await res.text()
      const problem = res.status !== 200 ? String(res.status) : typeof expect === 'function' ? expect(body) : expect.test(body) ? undefined : 'no match'
      if (problem) failures.push(`${siteDir} ${path}: ${problem}`)
    }
    failures.push(...await catalogsInScripts(siteDir, port, checks[0]![0]))
    // A redirect of the site file is permanent; Nuxt 4 and Nuxt 5 read its status from different fields.
    if (siteDir === docs) {
      const { status, headers } = await fetch(`http://localhost:${port}/en/docs`, { redirect: 'manual' })
      if (status !== 301 || headers.get('location') !== '/docs') failures.push(`${siteDir} /en/docs: ${status} to ${headers.get('location')}, not 301 to /docs`)
    }
    // The share card of the first page, rendered by nuxt-og-image with Ginko's template. Its URL starts with the site's
    // own address, so only the path is asked for here. A site without nuxt-og-image (a template that has none yet) has no card.
    const pkg = JSON.parse(readFileSync(join(siteDir, 'package.json'), 'utf8'))
    if (!pkg.dependencies?.['nuxt-og-image'] && !pkg.devDependencies?.['nuxt-og-image'] && !pkg.dependencies?.['@nuxtjs/seo']) return failures
    const first = await (await fetch(`http://localhost:${port}${checks[0]![0]}`)).text()
    const card = metaContent(first, 'og:image')
    const res = card === undefined ? undefined : await fetch(`http://localhost:${port}${new URL(card).pathname}`)
    if (!res || res.status !== 200 || !res.headers.get('content-type')?.startsWith('image/')) failures.push(`${siteDir} share card ${card ?? '(no og:image)'}: ${res?.status} ${res?.headers.get('content-type')}`)
  } finally {
    server.kill()
  }
  return failures
}

// 1. New sites from create-ginko (files only, no platform): the plain starter and every preset it offers.
// Every preset folder (`<preset>` or `<preset>-<lang>`) becomes a site, so a new preset cannot skip the gate.
// The gastro starters get one more dish, turned off with `onMenu: false`: their menu page must leave it out (dishOn).
// The page payload still carries every dish, so the check reads the rendered names (`<strong>`).
const OFF_MENU = '---\ncategory: soups\nname: Off-season soup\nprice: 7\nveg: vegan\nonMenu: false\n---\n'
const offMenuLeftOut: Check = ['/', (body) => (!body.includes('</strong>') ? 'renders no dish'
  : body.includes('<strong>Off-season soup</strong>') ? 'shows a dish turned off with onMenu: false' : undefined)]
const created: Record<string, Check[]> = {
  starter: [['/', /<h1>Hello Ginko<\/h1>/], ['/sitemap.xml', /<urlset/]],
  gastro: [['/', /<h1>Opening hours<\/h1>[\s\S]*Tomato soup/], offMenuLeftOut],
  'gastro-de': [['/', /<h1>Öffnungszeiten<\/h1>[\s\S]*Tomatensuppe/], offMenuLeftOut],
  docs: [['/docs/getting-started', /class="docs-sidebar/]],
  'docs-de': [['/docs/einstieg', /lang="de"[\s\S]*class="docs-sidebar[\s\S]*Seiten schreiben/]],
  // The templates (templates/<name>, bundled by create-ginko's prepack), all languages.
  // The site feature's server plugin preloads the Latin web font file.
  'template-starter': [['/', /<h1[^>]*>Translations that read like the original<\/h1>/], ['/', /<link rel="preload" as="font" type="font\/woff2"/], ['/about', /<h1[^>]*>About<\/h1>/], ['/sitemap.xml', /<urlset/]],
  'template-restaurant': [['/', /<h1[^>]*>\s*Viennese cooking in a family Gasthaus/], ['/menu', /Liptauer with dark bread/], ['/de/speisekarte', /<html[^>]*lang="de/], ['/sitemap.xml', /<urlset/]],
  'template-portfolio': [['/', /<h1[^>]*>\s*Interiors and objects, designed in Hamburg/], ['/work/holm-chair', /A dining chair in solid oak/], ['/de/projekte', /<html[^>]*lang="de/], ['/sitemap.xml', /<urlset/]],
  'template-company': [['/', /<h1[^>]*>\s*Pumps and pumping stations/], ['/products', /HK centrifugal pumps/], ['/de/karriere', /<html[^>]*lang="de/], ['/sitemap.xml', /<urlset/]],
  'template-local-business': [['/', /<h1[^>]*>\s*Hofer Physio/], ['/treatments', /Manual lymphatic drainage/], ['/de/kontakt', /<html[^>]*lang="de/], ['/sitemap.xml', /<urlset/]],
  'template-nonprofit': [['/', /<h1[^>]*>\s*We look after the Fulda/], ['/news', /A new home for our tools/], ['/ar', /<html[^>]*dir="rtl"/], ['/news/rss.xml', /<rss[\s\S]*<item>/], ['/sitemap.xml', /<urlset/]],
  'template-blog': [['/', /<h1[^>]*>\s*Notes on the nature in and around the city/], ['/posts', /Swifts over the car park/], ['/de/beitraege/tags/voegel', /<html[^>]*lang="de/], ['/posts/rss.xml', /<rss/], ['/sitemap.xml', /<urlset/]],
  'template-docs': [['/', /<h1[^>]*>\s*Orbit SDK, the TypeScript client/], ['/docs/monitors', /monitors\.pause\(\)/], ['/de/docs/monitore', /<html[^>]*lang="de/], ['/changelog', /2\.1\.0/], ['/sitemap.xml', /<urlset/]],
  'template-events': [['/', /<h1[^>]*>\s*Open Data Days/], ['/programme', /Finding stories in public budgets/], ['/de/vortragende', /<html[^>]*lang="de/], ['/sitemap.xml', /<urlset/]],
  'template-saas': [['/', /<h1[^>]*>\s*Shift planning for care homes/], ['/pricing', /Standard[\s\S]*€219/], ['/de/neuerungen', /<html[^>]*lang="de/], ['/fr/tarifs', /<html[^>]*lang="fr/], ['/changelog/rss.xml', /<rss/], ['/sitemap.xml', /<urlset/]],
}
for (const name of ['starter', ...readdirSync(join(root, 'packages/create-ginko/presets'))]) {
  if (!created[name]) failures.push(`check:pack has no URL check for the create-ginko preset folder ${name}`)
  const [preset, lang] = name.split('-')
  const args = name === 'starter' ? '' : `--preset ${preset}${lang ? ` --locales ${lang}` : ''}`
  run(`node ${join(root, 'packages/create-ginko/index.mjs')} ${name} ${args}`, work)
  if (preset === 'gastro') writeFileSync(join(work, name, 'content/menu/5.off-season.md'), OFF_MENU)
  useTarballs(join(work, name))
}
// Every bundled template (pnpm pack ran create-ginko's build above) becomes a site, so a new template cannot skip the gate.
for (const name of readdirSync(join(root, 'packages/create-ginko/templates')).filter((entry) => !entry.endsWith('.json'))) {
  if (!created[`template-${name}`]) failures.push(`check:pack has no URL check for the create-ginko template ${name}`)
  run(`node ${join(root, 'packages/create-ginko/index.mjs')} template-${name} --template ${name}`, work)
  useTarballs(join(work, `template-${name}`))
}
// 2. The docs site on the docs layer.
const docs = join(work, 'docs-site')
mkdirSync(docs)
for (const f of ['app', 'content', 'public', 'ginko.config.ts', 'nuxt.config.ts', 'tsconfig.json']) cpSync(join(root, 'sites/docs', f), join(docs, f), { recursive: true })
// The dependencies of sites/docs itself (nuxt-og-image, typescript and the like); the Ginko ones point at the tarballs below.
const docsPkg = JSON.parse(readFileSync(join(root, 'sites/docs/package.json'), 'utf8'))
writeFileSync(join(docs, 'package.json'), JSON.stringify({ name: 'docs', private: true, type: 'module', dependencies: docsPkg.dependencies, devDependencies: docsPkg.devDependencies }))
// The shipped declarations must type the composables: if useGinko is `any`, the expect-error below is unused and typecheck fails.
mkdirSync(join(docs, 'app/utils'), { recursive: true })
writeFileSync(join(docs, 'app/utils/ginko-types.ts'), `export async function probe() {
  // @ts-expect-error a docs entry is not a number
  const n: number = (await useGinko('docs')).value.items[0]
  return n
}
`)
// A page of the site's own, as a site that embeds the docs has: with an app/pages folder Nuxt resolves the pages only
// after Nitro has started, and the layer's feed handlers (checked below) were missing from the build.
mkdirSync(join(docs, 'app/pages'), { recursive: true })
writeFileSync(join(docs, 'app/pages/impressum.vue'), '<template><main><h1>Impressum</h1></main></template>\n')
// sites/docs is in English only. The copy gets a second language (French: one docs page and one post), so the layer
// is still checked with one: a prefixed page, the prefixed feed, `<html lang>` and hreflang. The translated post has
// as many tags as the English one: a list translates row by row.
const docsConfig = join(docs, 'ginko.config.ts')
const oneLanguage = `const locales = ['en'] as const`
if (!readFileSync(docsConfig, 'utf8').includes(oneLanguage)) throw new Error(`check:pack: sites/docs/ginko.config.ts no longer has \`${oneLanguage}\`; adapt the second language of the copy.`)
writeFileSync(docsConfig, readFileSync(docsConfig, 'utf8').replace(oneLanguage, `const locales = ['en', 'fr'] as const`))
const translationOf = (folder: string, name: string) => join(docs, 'content', folder, readdirSync(join(docs, 'content', folder)).find((file) => file.endsWith(`.${name}.md`))!.replace(/\.md$/, '.fr.md'))
writeFileSync(translationOf('docs', 'getting-started'), '---\ntitle: Démarrage\ndescription: Créer un site Ginko.\nslug: demarrage\n---\n\nUn site en cinq minutes.\n')
writeFileSync(translationOf('posts', 'blog-from-files'), '---\ntitle: Un blog depuis des fichiers\ndescription: Un article par fichier.\ntags: [Fichiers, Blog]\nslug: blog-depuis-des-fichiers\n---\n\nChaque article est un fichier.\n')
useTarballs(docs)
// 3. The same docs site with the Nuxt SEO modules (internals/decisions.md D4): they own sitemap and robots.txt, Ginko
// hands them its URLs, address, name and languages. @nuxtjs/seo brings its own nuxt-og-image.
const docsSeo = join(work, 'docs-seo')
cpSync(docs, docsSeo, { recursive: true })
const seoPkg = JSON.parse(readFileSync(join(docsSeo, 'package.json'), 'utf8'))
delete seoPkg.dependencies['nuxt-og-image']
delete seoPkg.devDependencies['nuxt-og-image']
seoPkg.dependencies['@nuxtjs/seo'] = '6.0.1'
writeFileSync(join(docsSeo, 'package.json'), JSON.stringify(seoPkg, null, 2))
const seoConfig = join(docsSeo, 'nuxt.config.ts')
writeFileSync(seoConfig, readFileSync(seoConfig, 'utf8').replace(/modules: \[[^\]]*\]/, `modules: ['@nuxtjs/seo', '@lupinum/ginko/nuxt']`))

/** Runs the tasks with at most `size` at a time, results in task order. */
async function pool<T>(size: number, tasks: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = []
  let next = 0
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < tasks.length) {
      const i = next++
      results[i] = await tasks[i]!()
    }
  }))
  return results
}

// At most 4 sites install, build and serve at once: all 17 together ran the 16 GB CI runner out of memory (the runner
// shut down in the middle of check:pack).
const results = await pool(4, [
  ...Object.entries(created).map(([name, checks]) => () => checkSite(join(work, name), checks)),
  () => checkSite(docs, [
    ['/docs/getting-started', /class="docs-sidebar/], ['/fr/docs/demarrage', /lang="fr"/], ['/__ginko/search/en.json', /"url":"\/docs\//],
    // An address of the German pages the docs had until November 2026 leads to the English page (the site's `redirects`).
    ['/de/docs/einstieg', /<html[^>]*lang="en"[\s\S]*<h1[^>]*>\s*Quick start/],
    // The layer's two feed handlers: the main language and a prefixed one, next to a page of the site's own.
    ['/impressum', /<h1>Impressum<\/h1>/], ['/blog/rss.xml', /<rss[\s\S]*<item>/], ['/fr/blog/rss.xml', /<rss[\s\S]*<item>/],
  ], { ginkoCheck: false }),
  () => checkSite(docsSeo, [
    ['/docs/getting-started', seoHead('en')], ['/fr/docs/demarrage', seoHead('fr')], ['/', seoHead('en')],
    // Ginko's entries with hreflang, on the site's address (not the request host).
    ['/sitemap.xml', /<loc>https:\/\/ginko\.lupinum\.com\/docs\/getting-started<\/loc>[\s\S]*hreflang="fr"/],
    // localhost is a preview host: never indexable, also for @nuxtjs/robots.
    ['/robots.txt', /Disallow: \/\s*$/m],
  ], { ginkoCheck: false }),
])
failures.push(...results.flat())
console.log(failures.length ? `FAIL check:pack${nuxt5 ? ` (${nuxt5})` : ''}\n${failures.join('\n')}${process.env.GINKO_KEEP_WORK ? '' : '\nGINKO_KEEP_WORK=1 keeps the sites for a look.'}` : `OK check:pack${nuxt5 ? ` (${nuxt5})` : ''}: the create-ginko starters (plain, gastro, gastro --locales de, docs, docs --locales de), its templates (${Object.keys(created).filter((n) => n.startsWith('template-')).join(', ')}) and sites/docs (also with @nuxtjs/seo) build, serve, render share cards and type-check from the tarballs`)
process.exit(failures.length ? 1 : 0)
