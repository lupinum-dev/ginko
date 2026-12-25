// What a stored text means must not change with a comark version: sites, bundles and the editor rely on the tree.
// comark 0.10 and 0.11 read some texts another way than 0.9 did. These plugins keep Ginko's reading; each one says
// what a client would see without it.
import type { ComarkPlugin, MarkdownExitPlugin, Node } from 'comark'
import { defineComarkPlugin } from 'comark'
import { parseYaml } from 'comark/utils/yaml'

/**
 * The YAML front matter of a file, split as `splitFrontMatter` in @lupinum/ginko-content (the writer) splits it: from a
 * `---` at the start to the next line that starts with `---`. comark's own plugin only warns about broken YAML and goes on
 * without any value, so a page would lose its title and its fields in silence; here `parseYaml` throws.
 * `onBody` gets the text after it.
 */
export function fileFrontmatter(onBody: (body: string) => void): ComarkPlugin {
  return defineComarkPlugin(() => ({
    name: 'ginko-frontmatter',
    pre(state) {
      const text = state.markdown
      const end = text.startsWith('---') ? text.indexOf('\n---') : -1
      const yaml = end === -1 ? '' : text.slice(4, text[end - 1] === '\r' ? end - 1 : end)
      if (yaml) {
        state.frontmatter = parseYaml(yaml) ?? {}
        state.markdown = text.slice(end + 4 + (text[end - 1] === '\r' ? 1 : 0))
      }
      onBody(state.markdown.replace(/^\r?\n/, ''))
    },
  }))()
}

const DEFINITION = /^\[\^([^\s\]]+)\]:[ \t]?(.*)$/gm

/**
 * Footnote definitions are taken out before the text is parsed. comark reads a definition as a block of its own, which
 * ends a list: `1. a[^1]`, its note, `2. b` would become two lists. Code keeps its lines: a first pass over the blocks
 * says where code is. Runs after `footnotes()`, whose definitions it sets.
 */
export function footnoteDefinitions(): ComarkPlugin {
  return defineComarkPlugin(() => {
    const definitions = new Map<string, string>()
    let md: Parameters<MarkdownExitPlugin>[0]
    return {
      name: 'ginko-footnote-definitions',
      markdownItPlugins: [((parser) => { md = parser }) satisfies MarkdownExitPlugin],
      pre(state) {
        const text = state.markdown
        if (text.search(DEFINITION) === -1) return
        const blocks: Parameters<typeof md.block.parse>[3] = []
        md.block.parse(text.replace(/\r\n/g, '\n'), md, {}, blocks)
        const code = blocks.filter((token) => (token.type === 'fence' || token.type === 'code_block') && token.map)
        let line = 0
        let counted = 0
        state.markdown = text.replace(DEFINITION, (definition: string, label: string, note: string, at: number) => {
          for (; counted < at; counted++) if (text[counted] === '\n') line++
          if (code.some(({ map }) => map![0] <= line && line < map![1])) return definition
          definitions.set(label, note.trim())
          return ''
        })
      },
      markdownItPost(state) { state.footnote = definitions },
    }
  })()
}

/** The lines around a component's YAML properties, as comark's `components` plugin reads them. */
const PROPS_BLOCK: Readonly<Record<string, string>> = {
  '---': '---', '```yaml [props]': '```', '```yml [props]': '```', '~~~yaml [props]': '~~~', '~~~yml [props]': '~~~',
}

/**
 * Component properties that are no valid YAML, or that use an alias (`*name`, refused since comark 0.10), are a problem of
 * the text (`onProblem` gets the line, from 0). comark throws, so the editor could not open the text and one stored text
 * would stop everything that is parsed with it. The component stays, without these properties.
 */
export function readableProps(onProblem: (line: number) => void): ComarkPlugin {
  return defineComarkPlugin(() => ({
    name: 'ginko-props',
    markdownItPlugins: [((md) => {
      md.block.ruler.before('comark_block_yaml', 'ginko-props', (state, startLine, endLine, silent) => {
        const open = (state.env.comarkBlockTokens as { map?: [number, number] }[] | undefined)?.[0]
        const lineAt = (line: number) => state.src.slice(state.bMarks[line]! + state.tShift[startLine]!, state.eMarks[line])
        const close = PROPS_BLOCK[lineAt(startLine)]
        if (silent || !open || !close || (close === '---' && startLine !== (open.map?.[0] ?? -1) + 1)) return false
        let end = startLine + 1
        while (end < endLine && lineAt(end) !== close) end++
        if (end === endLine) return false
        try {
          parseYaml(state.getLines(startLine + 1, end, state.blkIndent, false))
          return false
        } catch {
          onProblem(startLine)
          state.line = end + 1
          return true
        }
      })
    }) satisfies MarkdownExitPlugin],
  }))()
}

/**
 * An inline component starts a text or follows a space or one of these characters. comark also starts one after `(` and
 * quotation marks, so the word in `(:wichtig)` or `„:wichtig“` would vanish from the page as an empty component.
 */
const BEFORE_COMPONENT = /[ \t\n*_[\]})>]/

export function inlineComponentStart(): ComarkPlugin {
  return defineComarkPlugin(() => ({
    name: 'ginko-component-start',
    markdownItPlugins: [((md) => {
      md.inline.ruler.before('comark_inline_component', 'ginko-component-start', (state, silent) => {
        if (state.src[state.pos] !== ':' || state.pos === 0 || BEFORE_COMPONENT.test(state.src[state.pos - 1]!)) return false
        if (!silent) state.pending += ':'
        state.pos++
        return true
      })
    }) satisfies MarkdownExitPlugin],
  }))()
}

/**
 * The paragraphs of the tree (with `autoUnwrap: false`): an element whose only content is one paragraph holds that
 * paragraph's content (`- a`, a component with one line). comark also unwraps a paragraph next to a nested list or a
 * named slot, which takes the `<p>` and its spacing off the page. Also left out, as before: a heading without text (a
 * lone `#`) and an empty `alt`. Runs before every plugin that reads the tree.
 */
export function paragraphs(): ComarkPlugin {
  return defineComarkPlugin(() => ({
    name: 'ginko-paragraphs',
    post(state) { state.tree.nodes = shaped(state.tree.nodes) },
  }))()
}

function shaped(nodes: readonly Node[]): Node[] {
  return nodes.filter((node) => typeof node === 'string' || node.length > 2 || !/^h[1-6]$/.test(node[0] ?? '')).map((node) => {
    if (typeof node === 'string' || node[0] === null) return node
    const [tag, props, ...inner] = node
    if (tag === 'img' && props.alt === '') {
      const { alt: _alt, ...rest } = props
      return [tag, rest]
    }
    const children = shaped(inner)
    const content = children.filter((child) => typeof child !== 'string' || /[^ \t\n\f\r]/.test(child))
    const only = content.length === 1 ? content[0]! : ''
    if (tag !== 'p' && typeof only !== 'string' && only[0] === 'p') return [tag, { ...only[1], ...props }, ...(only.slice(2) as Node[])]
    return [tag, props, ...children]
  })
}
