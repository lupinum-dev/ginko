// The guide in the package (node_modules/@lupinum/ginko/guide/, named in a new site's AGENTS.md): the docs pages an agent
// needs to work on a site, as plain Markdown files for the installed version. Made from sites/docs/content/docs (main
// language): the `::` components stay as they are, a link to another guide page becomes a relative file link, a link to
// a docs page outside the guide becomes its address on the docs site. Every relative link and anchor must resolve, or
// the build fails.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseMarkdown } from '../src/core/markdown.ts'

/** The pages of the guide, in the order of its index: working with an agent first, then the model, then the reference. */
export const GUIDE_PAGES = [
  'work-on-a-site-with-an-agent',
  'model-your-content', 'entry-pages', 'timed-entries', 'write-content-in-files', 'images', 'ready-made-bricks',
  'read-content-in-a-page', 'translate-addresses',
  'define-site', 'bricks', 'field-types', 'reading-content', 'content-from-files', 'cli', 'limits', 'errors',
  'what-markdown-may-contain', 'change-the-model',
]
const DOCS_URL = 'https://ginko.lupinum.com/docs'

/** The anchors of a Markdown text as the docs site makes them: Ginko's own parser (an h3's id carries its h2's). */
async function anchors(text: string): Promise<Set<string>> {
  const found = new Set<string>()
  const visit = (node: unknown) => {
    if (!Array.isArray(node)) return
    const [, props, ...children] = node as [unknown, { id?: unknown } | null, ...unknown[]]
    if (typeof props?.id === 'string') found.add(props.id)
    children.forEach(visit)
  }
  ;(await parseMarkdown(text)).value.nodes.forEach(visit)
  return found
}

/** Writes the guide into `out` and returns the links that do not resolve (empty when the guide is whole). */
export async function buildGuide(docs: string, out: string): Promise<string[]> {
  const files = readdirSync(docs).filter((name) => /^\d+\.[\w-]+\.md$/.test(name))
  const fileOf = new Map(files.map((name) => [name.replace(/^\d+\./, '').replace(/\.md$/, ''), name]))
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const pages: { slug: string; title: string; description: string; text: string }[] = []
  const problems: string[] = []
  for (const slug of GUIDE_PAGES) {
    const file = fileOf.get(slug)
    if (!file) { problems.push(`${slug}: no page sites/docs/content/docs/<n>.${slug}.md`); continue }
    const source = readFileSync(join(docs, file), 'utf8')
    const front = /^---\n([\s\S]*?)\n---\n/.exec(source)
    const field = (key: string) => front && new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(front[1]!)?.[1]?.replace(/^["']|["']$/g, '')
    const title = field('title') ?? slug
    const description = field('description') ?? ''
    let body = front ? source.slice(front[0].length) : source
    body = body.replace(/\]\(\$docs\.([\w-]+)(#[\w-]+)?\)/g, (_, target: string, hash = '') =>
      GUIDE_PAGES.includes(target) ? `](./${target}.md${hash})` : `](${DOCS_URL}/${target}${hash})`)
    // An image beside the page (`./kueche.jpg`) goes with it.
    for (const [, image] of body.matchAll(/\]\(\.\/([\w.-]+\.(?:jpe?g|png|webp|svg|gif))\)/g)) {
      if (existsSync(join(docs, image!))) copyFileSync(join(docs, image!), join(out, image!))
    }
    const text = `# ${title}\n\n${description ? `${description}\n` : ''}${body.startsWith('\n') ? '' : '\n'}${body}`
    writeFileSync(join(out, `${slug}.md`), text)
    pages.push({ slug, title, description, text })
  }
  const index = [
    '# Ginko guide',
    '',
    'The docs pages for working on a Ginko site, for the version installed beside this file. Each page is one file in this folder. The whole documentation is at https://ginko.lupinum.com/docs.',
    '',
    ...pages.map((page) => `- [${page.title}](./${page.slug}.md): ${page.description}`),
  ].join('\n')
  writeFileSync(join(out, 'index.md'), `${index}\n`)
  // Every relative link must name a file of the guide, and its anchor a heading of that file.
  const texts = new Map([['index', `${index}\n`], ...pages.map((page) => [page.slug, page.text] as [string, string])])
  const ids = new Map<string, Set<string>>(await Promise.all([...texts].map(async ([slug, text]) => [`${slug}.md`, await anchors(text)] as [string, Set<string>])))
  for (const [slug, text] of texts) {
    let fenced = false
    for (const line of text.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
      if (fenced) continue
      for (const [, target, hash] of line.replace(/`[^`]*`/g, '').matchAll(/\]\((\.\/[^)#\s]*|)(?:#([\w-]+))?\)/g)) {
        const file = target ? target.slice(2) : `${slug}.md`
        if (!existsSync(join(out, file))) { problems.push(`${slug}.md: the link ${target}${hash ? `#${hash}` : ''} names no file of the guide`); continue }
        if (hash && file.endsWith('.md') && !ids.get(file)?.has(hash)) problems.push(`${slug}.md: the link ${target}#${hash} names no heading of ${file}`)
      }
    }
  }
  return problems
}
