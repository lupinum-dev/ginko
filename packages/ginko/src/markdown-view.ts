// Renders a parsed Markdown tree (`MarkdownTree`) with comark's Vue renderer: no parser or highlighter
// runs here, the tree was built by `parseMarkdown`. Nuxt-free, so plain Vue apps use it directly; the
// Nuxt component (`nuxt/runtime/GinkoMarkdown.ts`) loads `{ ref }` values and renders through this one.
import { defineComponent, h, type Component, type PropType } from 'vue'
import { MarkdownDocument } from '@comark/vue'
import type { MarkdownTree } from './core/index.ts'
import { attributeProblem, type AttributeRegistry } from './core/markdown.ts'
import { BLOCKED_TAGS } from './core/components.ts'
import { aspectRatio, frameStyle, isAspectRatio } from './core/frames.ts'

// KaTeX and mermaid.js are not part of Ginko's bundle, so math and mermaid nodes show their source:
// math as `<code class="math">`, mermaid as `<pre class="mermaid">` (the markup mermaid.js looks for).
// A ```md preview fence (`example`, from @lupinum/ginko-content) shows its code block alone.
// A site that wants real rendering passes its own `math` / `mermaid` / `example` components, which win over these.
const sourceOnly: Record<string, Component> = {
  math: defineComponent({
    name: 'GinkoMath',
    // The parser's `class` ("math inline" or "math block") falls through to the element.
    props: { content: { type: String, default: '' } },
    setup: (props) => () => h('code', props.content),
  }),
  mermaid: defineComponent({
    name: 'GinkoMermaid',
    props: { content: { type: String, default: '' } },
    setup: (props) => () => h('pre', { class: 'mermaid' }, props.content),
  }),
  example: defineComponent({
    name: 'GinkoExample',
    // Declared so the parsed preview does not fall through as an attribute; the code block is the slot.
    props: { preview: { type: Array, default: undefined } },
    setup: (_, { slots }) => () => slots.default?.(),
  }),
}

type Tree = MarkdownTree['nodes'][number]

const textOf = (node: Tree): string => (typeof node === 'string' ? node : Array.isArray(node) ? node.slice(2).map((child) => textOf(child as Tree)).join('') : '')

/**
 * A task list item (`- [x] text`) comes as `li > input` followed by the text. A bare checkbox has no name for a
 * screen reader, so each one gets the text of its item as `aria-label` (nested lists are not part of the label).
 */
function labelCheckboxes(node: Tree): Tree {
  if (!Array.isArray(node)) return node
  const [tag, props, ...children] = node as [string | null, Record<string, Tree>, ...Tree[]]
  let rest = children.map(labelCheckboxes)
  if (tag === 'li') {
    // A loose item wraps its text (and the checkbox) in a paragraph.
    const holder = Array.isArray(rest[0]) && rest[0][0] === 'p' ? 0 : -1
    const own = (holder === 0 ? (rest[0] as unknown[]).slice(2) : rest) as Tree[]
    const box = own.findIndex((child) => Array.isArray(child) && child[0] === 'input')
    if (box === 0) {
      const label = own.slice(1).filter((child) => !(Array.isArray(child) && (child[0] === 'ul' || child[0] === 'ol'))).map(textOf).join('').trim()
      const input = own[0] as [string, Record<string, Tree>]
      const labelled = label ? [input[0], { ...input[1], 'aria-label': label }] : input
      const next = [labelled, ...own.slice(1)] as Tree[]
      rest = holder === 0 ? [[...(rest[0] as unknown[]).slice(0, 2), ...next] as Tree, ...rest.slice(1)] : next
    }
  }
  return [tag, props, ...rest] as Tree
}

/**
 * The parser refuses blocked tags and the attributes its allowlist does not hold (`attributeProblem`) at build or save
 * time, but a tree can reach this component without the parser (a platform bundle, an import), or with a registry that
 * declares a blocked tag (`embed`, see COMPONENT_ONLY_TAGS) on a host that maps no component to it. So the renderer
 * applies the same rules: a blocked tag with no component in `components` goes with its children, and every attribute
 * the allowlist refuses goes (the element stays, without the attribute). `template` stays: comark's slot nodes use it,
 * and the native element is inert.
 */
function dropUnsafe(node: Tree, components: Record<string, unknown>, registry: AttributeRegistry | undefined): Tree[] {
  if (!Array.isArray(node)) return [node]
  const [tag, props, ...children] = node as [string | null, Record<string, unknown>, ...Tree[]]
  if (tag && !Object.hasOwn(components, tag)) {
    // HTML tag names ignore case and a tree that skipped the parser can hold `SCRIPT`. The component lookup above keeps
    // the tag as written, because comark resolves components by that key.
    const lower = tag.toLowerCase()
    if (lower !== 'template' && BLOCKED_TAGS.has(lower)) return []
  }
  const safe = Object.fromEntries(Object.entries(props ?? {}).filter(([name, value]) => !attributeProblem(tag ?? '', name, value, registry)))
  return [[tag, safe, ...children.flatMap((child) => dropUnsafe(child, components, registry))] as Tree]
}

/**
 * A route link (`$docs.kosten`) that names no published page stays as written in the tree (the link check reports it,
 * resolveRouteLinks marks it `data-broken`), for example a link to a draft. As an address the browser would open
 * `$docs.kosten` relative to the page, a 404, so the link shows as its text until the target is published.
 */
function unwrapRouteLinks(node: Tree): Tree[] {
  if (!Array.isArray(node)) return [node]
  const [tag, props, ...children] = node as [string | null, Record<string, unknown>, ...Tree[]]
  const rest = children.flatMap(unwrapRouteLinks)
  if (tag === 'a' && typeof props?.href === 'string' && props.href.startsWith('$')) return rest
  return [[tag, props, ...rest] as Tree]
}

/**
 * A picture with a frame (`![…](…){aspect="4:3"}`) gets the frame's CSS, as `<GinkoImage>` writes it: the shape, and
 * the photo cut around its focus point (`focal`, from its library file) or, with `fit="contain"`, shown whole. Its
 * `height` takes the frame's shape too, so the browser keeps the right space free. Runs after `dropUnsafe`: the values
 * passed the allowlist, and `style` is written here, never taken from the text.
 *
 * A picture the text takes off small screens (`{hide="small"}`) gets `data-hide="small"`, and so does a paragraph that
 * holds nothing but such pictures, so it leaves no empty line. The renderer has no stylesheet: the site's styles hide
 * what carries the attribute (@lupinum/ginko-components does).
 */
function frameImages(node: Tree): Tree {
  if (!Array.isArray(node)) return node
  const [tag, props, ...children] = node as [string | null, Record<string, Tree>, ...Tree[]]
  if (tag !== 'img') {
    const shown = children.map(frameImages)
    const hidden = (child: Tree) => Array.isArray(child) && child[0] === 'img' && (child[1] as Record<string, unknown>)['data-hide'] === 'small'
    const onlyHidden = tag === 'p' && shown.some(hidden) && shown.every((child) => (typeof child === 'string' ? !child.trim() : hidden(child)))
    return [tag, onlyHidden ? { ...props, 'data-hide': 'small' } : props, ...shown] as Tree
  }
  const { aspect, fit, focal, hide, ...own } = props
  const rest = hide === 'small' ? { ...own, 'data-hide': 'small' } : own
  const position = typeof focal === 'string' ? focal : undefined
  if (!isAspectRatio(aspect)) return (position ? [tag, { ...rest, style: { objectPosition: position } }] : [tag, rest]) as unknown as Tree
  const width = Number(rest.width)
  const height = width > 0 ? { height: Math.round(width / aspectRatio(aspect)!) } : {}
  return [tag, { ...rest, ...height, style: frameStyle(aspect, fit === 'contain' ? 'contain' : 'cover', position) }] as unknown as Tree
}

/**
 * Every `id` with `prefix-` in front, and every `#` link to one: several Markdown bodies on one page (the releases of a
 * changelog) would otherwise repeat heading ids such as `fixed`, and a link would jump to the first one.
 */
function prefixIds(node: Tree, prefix: string): Tree {
  if (!Array.isArray(node)) return node
  const [tag, props, ...children] = node as [string | null, Record<string, unknown>, ...Tree[]]
  const next = { ...props }
  if (typeof next.id === 'string' && next.id) next.id = `${prefix}-${next.id}`
  if (typeof next.href === 'string' && next.href.length > 1 && next.href.startsWith('#')) next.href = `#${prefix}-${next.href.slice(1)}`
  return [tag, next, ...children.map((child) => prefixIds(child, prefix))] as Tree
}

/** The heading above the notes of a text, by language. The parser stores the plugin's English one in every tree. */
const FOOTNOTES_HEADINGS: Record<string, string> = { de: 'Fußnoten', en: 'Footnotes', es: 'Notas', fr: 'Notes' }

/** The notes heading in the reader's language, else the site's main language, else English. */
export function footnotesHeading(locale: string, mainLocale: string): string {
  const base = (code: string) => code.split('-')[0]!.toLowerCase()
  return FOOTNOTES_HEADINGS[base(locale)] ?? FOOTNOTES_HEADINGS[base(mainLocale)] ?? FOOTNOTES_HEADINGS.en!
}

/** The notes section's heading (`section.footnotes > h2#footnotes`) gets `heading`; a stored tree's "Footnotes" too. */
function headFootnotes(node: Tree, heading: string): Tree {
  if (!Array.isArray(node) || node[0] !== 'section' || (node[1] as Record<string, unknown> | undefined)?.class !== 'footnotes') return node
  return node.map((child, i) => (i > 1 && Array.isArray(child) && child[0] === 'h2' ? [child[0], child[1], heading] : child)) as Tree
}

export const GinkoMarkdown = defineComponent({
  name: 'GinkoMarkdown',
  props: {
    value: { type: Object as PropType<MarkdownTree | null | undefined>, default: undefined },
    /** Tag → component (or another tag name), e.g. `{ callout: Callout }`. Other tags use a global component of that name (PascalCase), else a plain element. */
    components: { type: Object as PropType<Record<string, Component | string>>, default: () => ({}) },
    /** The site's component registry (`components` in ginko.config.ts): a component keeps the props it declares there. Without it a component gets only `title`, `lang`, `dir` and `aria-*`. */
    registry: { type: Object as PropType<AttributeRegistry>, default: undefined },
    /** Puts `idPrefix-` before every id and `#` link of this body, for a page that shows several bodies. The tree's table of contents keeps the plain ids. */
    idPrefix: { type: String, default: '' },
    /** The reader's language and the site's main language: the heading above a text's footnotes follows them (footnotesHeading). */
    locale: { type: String, default: '' },
    mainLocale: { type: String, default: '' },
  },
  setup(props) {
    // The tree is plain JSON; comark's renderer takes the same `{ nodes }` shape.
    return () => {
      if (!props.value) return null
      const components = { ...sourceOnly, ...props.components }
      const safe = props.value.nodes.flatMap((node) => dropUnsafe(node, components, props.registry)).flatMap(unwrapRouteLinks).map(labelCheckboxes).map(frameImages)
        .map((node) => headFootnotes(node, footnotesHeading(props.locale, props.mainLocale)))
      const nodes = props.idPrefix ? safe.map((node) => prefixIds(node, props.idPrefix)) : safe
      return h(MarkdownDocument, { value: { nodes: nodes as never }, components })
    }
  },
})
