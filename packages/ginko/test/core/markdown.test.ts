import { describe, expect, test } from 'vitest'
import { coreMessage, fileRefsIn, parseMarkdown, plainText, type ComponentRegistry, type MarkdownProfile } from '../../src/core/index.ts'

describe('parseMarkdown profiles', () => {
  // Each row: text, profile, does the profile refuse it.
  test.each<[string, MarkdownProfile, boolean]>([
    ['Hallo **fett** und [Link](https://example.com)', 'inline', false],
    ['Eins\n\nZwei', 'inline', true],
    // A footnote is a block at the end of the text (the notes), so a one-line field refuses it; `basic` takes it.
    ['Eins[^1]\n\n[^1]: Quelle', 'inline', true],
    ['Eins[^1]\n\n[^1]: Quelle', 'basic', false],
    ['## Titel\n\n- a\n- b\n\n> Zitat', 'basic', false],
    ['| a |\n|---|\n| 1 |', 'basic', true],
    ['| a |\n|---|\n| 1 |\n\n```ts\nconst a = 1\n```', 'rich', false],
    ['::callout\nHi\n::', 'rich', true],
    ['::callout\nHi\n::', 'page', false],
    ['::script\nalert(1)\n::', 'page', true],
    ['**fett**{onclick="alert(1)"}', 'page', true],
    // DOM sink props: Vue assigns `el.outerHTML = value`, which puts raw HTML on the page at the next patch.
    ['**x**{outerHTML="<img src=x onerror=alert(1)>"}', 'inline', true],
    ['**x**{:innerText="x"}', 'page', true],
    ['[x](javascript:alert(1)){href="javascript:alert(1)"}', 'page', true],
    // Without a registry a component takes the global attributes only (title, lang, dir, aria-*).
    [':badge[neu]{href="/ok"}', 'page', true],
    [':badge[neu]{title="Neu" lang="de" aria-label="Neu"}', 'page', false],
    // style and id from the text (overlay, clash with Nuxt's own ids); parser-made ids and cell alignment stay.
    ['::div{style="position:fixed;inset:0"}\nx\n::', 'page', true],
    ['::div{#__NUXT_DATA__}\nx\n::', 'page', true],
    ['**x**{id="a"}', 'page', true],
    // One allowlist (attributeProblem): what Markdown writes per tag, plus title, lang, dir and aria-*.
    ['**x**{hidden tabindex="0"}', 'page', true],
    ['**x**{title="t" lang="en" dir="ltr" aria-label="x"}', 'inline', false],
    // A class or data-* of the text's own takes a rule of the site's CSS: an invisible link over the whole page
    // (`.ginko-quiz-input` of ginko-components, a Vue scoped rule through `data-v-<hash>`, a Tailwind utility).
    ['Neu: [Angebot ansehen](https://evil.example/deal){.ginko-quiz-input}', 'inline', true],
    ['[Hier klicken](https://evil.example/login){.input data-v-0a1b2c3d}', 'basic', true],
    ['**x**{data-x="1"}', 'inline', true],
    ['::div{.box}\nx\n::', 'page', true],
    ['- [ ] offen{.fixed}', 'basic', true],
    ['```mermaid {.fixed .inset-0}\ngraph TD; A-->B\n```', 'rich', true],
    ['[x](/a){target="_blank" rel="noopener noreferrer"}', 'inline', false],
    ['[x](/a){target="_top"}', 'inline', true],
    ['[x](https://example.com){target="_blank" rel="opener"}', 'inline', true],
    ['![x](/a.png){width="100" height="50" srcset="/a-640.webp 640w, /a.png 1280w" sizes="100vw"}', 'rich', false],
    ['![x](/a.png){srcset="/a.webp 640w, javascript:alert(1) 2x"}', 'rich', true],
    // A bound value must be JSON (comark looks anything else up in its render data); a bound address never passes.
    ['- [x] erledigt', 'basic', false],
    ['1. [ ] offen\n2. [x] erledigt', 'basic', false],
    ['**x**{:title="frontmatter.title"}', 'page', true],
    ["[x](/a){:href='\"/b\"'}", 'page', true],
    ['| a |\n|---|\n| 1 |\n\n**x**{style="text-align:left"}', 'rich', true],
    // `as` makes comark's renderer mount another component; only the alert plugin's own `as` stays.
    ['Hi **x**{as="embed" src="https://www.youtube.com/watch?v=abc"}', 'page', true],
    ['Hi **x**{as="embed" src="https://www.youtube.com/watch?v=abc"}', 'rich', true],
    ['> [!TIP]\n> Hinweis', 'basic', false],
    ['## Titel {#eigene-id}', 'page', false],
    ['| a | b |\n|:--|--:|\n| 1 | 2 |', 'page', false],
    ['Text[^1]\n\n[^1]: Fußnote', 'basic', false],
    ['Text[^1]\n\n[^1]: Fußnote', 'inline', true],
    ['Formel $x^2$', 'rich', false],
    ['Formel $x^2$', 'basic', true],
    ['$$\nE=mc^2\n$$', 'page', false],
    ['```mermaid\ngraph TD; A-->B\n```', 'rich', false],
    ['```mermaid\ngraph TD; A-->B\n```', 'basic', true],
    ['Super :tada:', 'inline', false],
  ])('%j as %s refused: %s', async (text, profile, refused) => {
    const { problems } = await parseMarkdown(text, { profile })
    expect(problems.length > 0).toBe(refused)
  })

  test('the problem names the attribute, and a registry prop of that name is kept', async () => {
    const refused = await parseMarkdown('::div{style="color:red"}\nx\n::', { profile: 'page' })
    expect(refused.problems).toEqual(['Die Eigenschaft „style“ ist nicht erlaubt.'])
    const components = { box: { kind: 'block', label: 'Box', describe: 'Box', props: { id: { type: 'text', optional: true } } } } as never
    const kept = await parseMarkdown('::box{id="a"}\nx\n::', { profile: 'page', components })
    expect(kept.problems).toEqual([])
  })

  test('an emoji shortcode becomes the character', async () => {
    const { value } = await parseMarkdown('Super :tada:', { profile: 'inline' })
    expect(plainText(value)).toBe('Super 🎉')
  })

  test('a bare URL and a bare domain become links', async () => {
    const { value } = await parseMarkdown('See https://example.com and www.example.org', { profile: 'inline' })
    expect(JSON.stringify(value.nodes)).toContain('["a",{"href":"https://example.com"},"https://example.com"]')
    expect(JSON.stringify(value.nodes)).toContain('"href":"http://www.example.org"')
  })

  test('the text before <!-- more --> is the summary, and the marker is gone', async () => {
    const withMarker = await parseMarkdown('Anriss **fett**\n\n<!-- more -->\n\nRest', { profile: 'basic' })
    expect(withMarker.value.summary).toEqual([['p', {}, 'Anriss ', ['strong', {}, 'fett']]])
    expect(plainText(withMarker.value)).toBe('Anriss fett\nRest')
    const without = await parseMarkdown('Anriss\n\nRest', { profile: 'basic' })
    expect('summary' in without.value).toBe(false)
  })

  test('plainText leaves out code blocks', async () => {
    const { value } = await parseMarkdown('Vorher\n\n```ts\nconst a = 1\n```\n\nNachher', { profile: 'rich' })
    expect(plainText(value)).toBe('Vorher\nNachher')
  })

  // Wrong behaviour caught: a reference definition became a nameless `component` node, so the text was refused with
  // "Komponente „component“ gibt es nicht", also when it defined a picture of the Files library.
  test('reference links and images resolve, and their definitions leave the tree', async () => {
    const text = 'Siehe die [Anleitung][g].\n\n![Logo][l]\n\n[g]: https://example.com/guide\n[l]: $file.k57logo'
    const { value, problems } = await parseMarkdown(text, { profile: 'rich' })
    expect(problems).toEqual([])
    expect(value.nodes).toEqual([
      ['p', {}, 'Siehe die ', ['a', { href: 'https://example.com/guide' }, 'Anleitung'], '.'],
      ['p', {}, ['img', { src: '$file.k57logo', alt: 'Logo' }]],
    ])
    expect(fileRefsIn(text)).toEqual(new Set(['k57logo']))
  })

  // Wrong behaviour caught: `<!-- TODO -->` was shown on the site as a paragraph of text, also when it held
  // formatting or commented out whole paragraphs.
  test.each([
    ['a comment in a line, one alone and one in code', 'Text <!-- TODO --> mehr\n\n<!--\nnur für uns\n-->\n\n`<!-- Code -->`', [['p', {}, 'Text mehr'], ['p', {}, ['code', {}, '<!-- Code -->']]]],
    ['formatting inside a comment', 'Text <!-- TODO: **fix** this --> weiter', [['p', {}, 'Text weiter']]],
    ['a commented-out section of two paragraphs', 'Eins\n\n<!--\nAlt\n\nAuch alt\n-->\n\nZwei', [['p', {}, 'Eins'], ['p', {}, 'Zwei']]],
  ])('HTML comments are notes in the stored text, the tree leaves them out: %s', async (_name, text, nodes) => {
    const { value, body } = await parseMarkdown(text, { profile: 'rich' })
    expect(value.nodes).toEqual(nodes)
    expect(body).toBe(text)
  })

  test('raw HTML stays text, so it never becomes an element', async () => {
    const { value, problems } = await parseMarkdown('<script>alert(1)</script>', { profile: 'page' })
    expect(problems).toEqual([])
    expect(value.nodes).toEqual([['p', {}, '<script>alert(1)</script>']])
  })

  // Wrong behaviour caught: a picture line without its "]" (or "[sic]" as text) was reported as the unknown
  // component "span", which does not point at the typo. A page text without a component registry accepted "[sic]"
  // before and must keep doing so: a stored text of such a site would otherwise fail its save and its build.
  test.each<[string, MarkdownProfile, ComponentRegistry | undefined, string[]]>([
    ['![Drohne auf Moos($file.x)', 'page', {}, ['„[Drohne auf Moos($file.x)“ ist weder Link noch Bild: Es fehlt „]“ oder die Adresse in runden Klammern. Eckige Klammern als Text: \\[ und \\].']],
    ['Er sagte [sic] dazu.', 'basic', {}, ['„[sic“ ist weder Link noch Bild: Es fehlt „]“ oder die Adresse in runden Klammern. Eckige Klammern als Text: \\[ und \\].']],
    ['Er sagte \\[sic\\] dazu.', 'basic', {}, []],
    ['Er sagte [sic] dazu.', 'page', undefined, []],
  ])('%j as %s: text in square brackets names the brackets', async (text, profile, components, problems) => {
    expect((await parseMarkdown(text, { profile, components })).problems).toEqual(problems)
  })

  test('a field value has no frontmatter: --- is a divider, not metadata', async () => {
    const field = await parseMarkdown('---\ntitle: x\n---\nText')
    expect(field.frontmatter).toEqual({})
    const file = await parseMarkdown('---\ntitle: x\n---\nText', { frontmatter: true })
    expect(file.frontmatter).toEqual({ title: 'x' })
    expect(plainText(file.value)).toBe('Text')
    expect(file.body).toBe('Text')
  })
})

// What a stored text means stays the same with a new comark (markdown-shape.ts). Each row is a text comark 0.11 reads
// another way on its own.
describe('the reading of stored text', () => {
  const nodesOf = async (text: string) => (await parseMarkdown(text, { profile: 'page' })).value.nodes

  test.each<[string, string, unknown[]]>([
    ['an item with a nested list keeps its paragraph', '- a\n  - b', [['ul', {}, ['li', {}, ['p', {}, 'a'], ['ul', {}, ['li', {}, 'b']]]]]],
    ['the text beside a named slot keeps its paragraph', '::card\nText\n\n#footer\nFuß\n::', [['card', {}, ['p', {}, 'Text'], ['template', { name: 'footer' }, 'Fuß']]]],
    ['a lone # is no empty heading', 'Eins\n\n#\n\nZwei', [['p', {}, 'Eins'], ['p', {}, 'Zwei']]],
    ['a word after a bracket or a quotation mark is no component', 'Hinweis (:wichtig) und „:wichtig“ (:smile:)', [['p', {}, 'Hinweis (:wichtig) und „:wichtig“ (😄)']]],
  ])('%s', async (_name, text, nodes) => {
    expect(await nodesOf(text)).toEqual(nodes)
  })

  // Wrong behaviour caught: an image without a description gets `alt=""`, and the check for a missing one stays quiet.
  test('an image without a description has no alt', async () => {
    expect(JSON.stringify(await nodesOf('![](/a.png)'))).toContain('["img",{"src":"/a.png"}]')
  })

  // Wrong behaviour caught: the note ends the list, and the second item starts a new one.
  test('a footnote between two items does not split the list', async () => {
    const nodes = await nodesOf('1. a[^1]\n[^1]: Notiz\n2. b')
    expect(nodes.map((node) => (Array.isArray(node) ? node[0] : node))).toEqual(['ol', 'section'])
    expect(plainText({ nodes: [nodes[0]!] })).toBe('a[1]\nb')
  })

  // Wrong behaviour caught: a scan of the lines takes the end of the code in the list for the start of a code block, so
  // the note below it leaves the page; and the text behind a line separator (pasted from Word) goes with the note.
  test.each([
    ['below code in a list', '- ```\n  c\n  ```\n\nText[^1]\n\n[^1]: Notiz', 'Text[1]'],
    ['with a line separator', 'Text[^1]\n\n[^1]: Notiz\u2028Rest', 'Text[1]\n\u2028Rest'],
  ])('a footnote %s stays, and so does the text around it', async (_name, text, before) => {
    const nodes = await nodesOf(text)
    expect(plainText({ nodes: nodes.slice(0, -1) })).toBe(before)
    expect(JSON.stringify(nodes.at(-1))).toContain('"fn-1"},"Notiz"')
  })

  // Wrong behaviour caught: the parser throws, so the editor cannot open the text and every text parsed with it fails.
  test.each(['a: &x 1\nb: *x', 'title: Hallo: Welt'])('component properties that cannot be read are a problem with a line: %j', async (yaml) => {
    const { value, problemMessages, hidden } = await parseMarkdown(`Text\n\n::card\n---\n${yaml}\n---\nInhalt\n::`, { profile: 'page' })
    expect(problemMessages.map((p) => [p.key, p.line])).toEqual([['markdown.componentProps', 4]])
    expect(value.nodes).toEqual([['p', {}, 'Text'], ['card', {}, 'Inhalt']])
    expect(hidden).toBe(true)
  })

  // Wrong behaviour caught: the file loses its title and all its fields, and only a warning says so.
  test.each(['title: Hallo: Welt', '\ttitle: a', 'a: 1\na: 2'])('broken front matter is an error: %j', async (yaml) => {
    await expect(parseMarkdown(`---\n${yaml}\n---\n\nText`, { frontmatter: true })).rejects.toThrow()
  })

  // Wrong behaviour caught: the reader and the writer (`splitFrontMatter` in ginko-content) split a file at another line.
  test('front matter ends at the next line that starts with ---', async () => {
    const file = await parseMarkdown('---\r\ntitle: a\r\n--- \r\n\r\nText', { frontmatter: true })
    expect(file.frontmatter).toEqual({ title: 'a' })
    expect((await parseMarkdown('---\ntitle: a\n----\nText', { frontmatter: true })).frontmatter).toEqual({ title: 'a' })
  })
})

describe('fileRefsIn', () => {
  // Wrong behaviour caught: a `$file.<id>` in code counted as a picture: another site's ID in a code example blocked
  // the save, and an own file named only in inline code could not go to the trash.
  test.each([
    ['fenced code', '```md\n![Doku]($file.fremd)\n```', []],
    ['a tilde fence with a longer close', '~~~\n![Doku]($file.fremd)\n~~~~', []],
    ['inline code', 'So geht es: `![x]($file.k57a)`', []],
    ['a picture after inline code', '`Code` und ![Hund]($file.k57a)', ['k57a']],
    ['an escaped backtick is no code', 'Geht\\`s gut? ![x]($file.k57a) Ja, geht\\`s.', ['k57a']],
    ['a picture after a closed fence', '```\nx\n```\n\n![Hund]($file.k57a)', ['k57a']],
    ['the YAML props block of a component', '::figure\n```yaml [props]\nsrc: $file.k57a\n```\n::', ['k57a']],
  ])('%s', (_name, text, ids) => {
    expect([...fileRefsIn(text)]).toEqual(ids)
  })
})

describe('footnotes', () => {
  const notesOf = async (text: string) => {
    const { value, problems } = await parseMarkdown(text, { profile: 'basic' })
    const list = (value.nodes.at(-1) as unknown[]).find((n) => Array.isArray(n) && n[0] === 'ol') as unknown[]
    return { notes: list.slice(2).map((li) => (li as unknown[]).slice(2, -2)), problems }
  }

  // Wrong behaviour caught: a note stays one raw string, so the site shows `*this*` and `[a](…)` literally and a bare
  // address is no link.
  test('a note is inline Markdown: emphasis, links and bare addresses, by the rules of the text', async () => {
    const { notes, problems } = await notesOf('Text[^1].\n\n[^1]: See *this*, [the page](https://example.org) and https://example.com/x.\n')
    expect(problems).toEqual([])
    expect(notes).toEqual([[
      'See ', ['em', {}, 'this'], ', ', ['a', { href: 'https://example.org' }, 'the page'], ' and ',
      ['a', { href: 'https://example.com/x' }, 'https://example.com/x'], '.',
    ]])
  })

  // Wrong behaviour caught: a note smuggles in what the inline rules refuse (an unsafe link, a component).
  test.each([
    ['[x](/a){onclick="alert(1)"}', 'blocked attribute'],
    [':badge[neu]', 'component'],
  ])('a note the inline rules refuse is a problem of the text: %s (%s)', async (note) => {
    const { problems } = await notesOf(`Text[^1].\n\n[^1]: ${note}\n`)
    expect(problems.length).toBeGreaterThan(0)
  })

  // Wrong behaviour caught: an owner with several notes gets a problem that does not say which note it is in. The
  // number is the reader's (order of first use), not the order of the definition lines.
  test('a note problem names the note by its number, in every language', async () => {
    const { problems, problemMessages } = await parseMarkdown('Eins[^b] und zwei[^a].\n\n[^a]: ## Titel\n[^b]: Gut.\n', { profile: 'basic' })
    expect(problems).toEqual(['Fußnote 2: „h2“ ist hier nicht erlaubt (nur Text mit fett, kursiv, Code und Links).'])
    expect(problemMessages[0]!.note).toBe(2)
    expect(coreMessage('en', problemMessages[0]!.key, problemMessages[0]!.params)).toMatch(/^Footnote 2: /)
  })
})
