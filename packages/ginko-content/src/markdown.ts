import { parseMarkdown as parseCore, type Described, type ParsedMarkdown, type ParseOptions } from '@lupinum/ginko/internal'
import shiki from '@comark/plugin-shiki'
import { defineComarkPlugin, type Node as ComarkNode } from 'comark'
import { visit } from 'comark/utils'
import { bundledLanguages } from 'shiki/langs'
import { bundledThemes } from 'shiki/themes'

// Languages that are preloaded into the one Shiki highlighter. Other languages render as plain code.
const languageNames = ['typescript', 'javascript', 'json', 'vue', 'bash', 'markdown', 'yaml', 'html', 'css'] as const

/**
 * Comark's Shiki plugin keeps one highlighter for the whole process, so the plugin and its grammars
 * are loaded once here and reused by every call. Shiki writes the theme names into the class of `pre`; the
 * renderer keeps that class only with these two names (`TAG_ATTRIBUTES` in @lupinum/ginko's core/markdown.ts).
 */
async function createPlugins() {
  const [light, dark] = await Promise.all([bundledThemes['github-light'](), bundledThemes['catppuccin-mocha']()])
  const languages = await Promise.all(languageNames.map((name) => bundledLanguages[name]()))
  return [
    shiki({
      registerDefaultThemes: false,
      registerDefaultLanguages: false,
      themes: { light: light.default, dark: dark.default },
      languages: languages.map((language) => language.default),
    }),
    codeLines(),
  ]
}

/**
 * The line break of a code line stands behind its `span`, not in it, and the line has its own `display`. comark's plugin
 * puts the break inside: a highlighted line is an inline block (`code.css` in @lupinum/ginko-components), so the line
 * after it would stand beside it. Sites style the lines of code by this markup.
 */
const codeLines = defineComarkPlugin(() => ({
  name: 'ginko-code-lines',
  post(state) {
    visit(state.tree, (node) => Array.isArray(node) && node[0] === 'code', (node) => {
      const [tag, props, ...children] = node as [string, Record<string, unknown>, ...ComarkNode[]]
      return [tag, props, ...children.flatMap((line): ComarkNode[] => {
        const classes = Array.isArray(line) && line[0] === 'span' ? String(line[1].class ?? '').split(' ') : []
        if (!classes.includes('line')) return [line]
        const [, own, ...tokens] = line as [string, Record<string, unknown>, ...ComarkNode[]]
        const ends = tokens.at(-1) === '\n'
        const style = `display: ${classes.includes('highlight') ? 'inline-block' : 'inline'}`
        return [['span', { ...own, style }, ...(ends ? tokens.slice(0, -1) : tokens)], ...(ends ? ['\n'] : [])]
      })]
    })
  },
}))

let plugins: ReturnType<typeof createPlugins> | undefined

/** One Markdown file, parsed: the body tree, plus what the profile does not allow inside its ```md preview fences. */
export interface ParsedFile extends ParsedMarkdown {
  /** Problems of the preview fences only; the body's own problems are reported by validate() on the body text. */
  previewProblems: Described[]
}

/**
 * One Markdown file → frontmatter and body tree: the core parser (heading anchors, toc) with the
 * Shiki plugin (themes github-light and catppuccin-mocha; code panels are dark, so the dark one shows) added. Profile checks are left to validate().
 * Components (`::callout` blocks and `<Callout>` tags) stay as element nodes; the site maps them.
 * `check` is the markdown field's profile and the site's components: the preview of a ```md preview fence is rendered
 * like the body, but validate() sees only the fence's code, so the preview is checked here.
 */
export async function parseFile(text: string, check: Pick<ParseOptions, 'profile' | 'components'> = {}): Promise<ParsedFile> {
  const shikiPlugins = await (plugins ??= createPlugins())
  const parsed = await parseCore(text, { frontmatter: true, plugins: shikiPlugins })
  const previewProblems: Described[] = []
  parsed.value.nodes = await withPreviews(parsed.value.nodes, async (code) => {
    const preview = await parseCore(code, { ...check, plugins: shikiPlugins })
    previewProblems.push(...preview.problemMessages)
    return preview.value.nodes
  })
  return { ...parsed, previewProblems }
}

type Node = string | [string, Record<string, unknown>, ...Node[]]
const textOf = (node: Node): string => (typeof node === 'string' ? node : node.slice(2).map((n) => textOf(n as Node)).join(''))

/**
 * A ```md preview fence shows its Markdown and what it renders: it becomes `['example', { preview }, pre]`, the
 * parsed content in the `preview` prop and the code block as the child. The preview sits in a prop, so its
 * headings stay out of the page's table of contents and its text out of search. `GinkoMarkdown` shows the code
 * block alone unless the site passes an `example` component (as @lupinum/ginko-docs does).
 */
async function withPreviews<T>(nodes: T[], parse: (code: string) => Promise<unknown[]>): Promise<T[]> {
  return Promise.all(nodes.map(async (raw) => {
    const node = raw as Node
    if (typeof node === 'string') return raw
    const [tag, props, ...children] = node
    if (tag === 'pre' && props.language === 'md' && /(?:^|\s)preview(?:\s|$)/.test(String(props.meta ?? ''))) {
      return ['example', { preview: await parse(textOf(node).replace(/\n$/, '')) }, node] as T
    }
    return [tag, props, ...await withPreviews(children, parse)] as T
  }))
}
