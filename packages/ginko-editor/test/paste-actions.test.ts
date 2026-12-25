// @vitest-environment happy-dom
// What a paste or drop does beyond cleaning HTML: Markdown text, addresses, pictures; the upload place; problems at blocks.
import { components } from '@lupinum/ginko-components/registry'
import { coreMessage, type MarkdownProfile } from '@lupinum/ginko/internal'
import { Slice } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { describe, expect, test, vi } from 'vitest'
import {
  cancelUpload, createGinkoEditor, docProblems, figureTag, finishUpload, footnoteNumber, imageFrameOf, imageHiddenOnSmall, isUploading, linkCardTag, makeFigure, makeLinkCard, setImageFrame, setImageHiddenOnSmall, sourceProblems, startUpload,
  type GinkoEditorOptions, type GinkoRichEditor,
} from '../src/core/index.ts'

async function open(text: string, profile: MarkdownProfile = 'page', extra: Partial<GinkoEditorOptions> = {}) {
  const handle = await createGinkoEditor({ text, profile, components, element: document.createElement('div'), ...extra })
  if (handle.mode !== 'rich') throw new Error(`rich expected: ${handle.problems.join(' ')}`)
  return handle as GinkoRichEditor
}

/** Runs the editor's paste handler with a clipboard of the given texts and files. */
function paste(handle: GinkoRichEditor, clipboard: { text?: string; html?: string; files?: File[] }): boolean {
  const { view } = handle.editor
  const event = { clipboardData: { getData: (type: string) => (type === 'text/html' ? clipboard.html ?? '' : type === 'text/plain' ? clipboard.text ?? '' : ''), files: clipboard.files ?? [] } } as unknown as ClipboardEvent
  return Boolean(view.someProp('handlePaste', (f) => f(view, event, Slice.empty, false)))
}

const tick = () => new Promise((r) => setTimeout(r, 20))

describe('plain text that is Markdown', () => {
  test('is parsed: a heading and a list become nodes, not the characters', async () => {
    const handle = await open('', 'basic')
    expect(paste(handle, { text: '## Titel\n\n- eins\n- zwei' })).toBe(true)
    await tick()
    expect(await handle.markdown()).toBe('## Titel\n\n- eins\n- zwei')
  })

  // Wrong behaviour caught: a pasted note takes the parsed text as its source, so `\*` and `\[` lose their backslash
  // and the saved note is other Markdown than the pasted one.
  test('a pasted footnote keeps the Markdown source of its note', async () => {
    const handle = await open('', 'basic')
    expect(paste(handle, { text: 'Eins[^1] und zwei[^2]\n\n[^1]: 5 \\* 3 \\* 2\n[^2]: a \\[b\\]' })).toBe(true)
    await tick()
    expect(await handle.markdown()).toBe('Eins[^1] und zwei[^2]\n\n[^1]: 5 \\* 3 \\* 2\n[^2]: a \\[b\\]')
  })

  // Wrong behaviour caught: a pasted `[^1]` with its own note joins the text's `[^1]`, and one of the notes is lost.
  test.each([
    ['Markdown text', (handle: GinkoRichEditor) => paste(handle, { text: 'b[^1]\n\n[^1]: B' })],
    ['the editor\'s own HTML', (handle: GinkoRichEditor) => handle.editor.view.pasteHTML('<p>b<sup data-ginko-footnote="1" title="B">1</sup></p>')],
  ])('a pasted footnote with a used label and another note gets the next number (%s)', async (_, run) => {
    const handle = await open('a[^1]\n\n[^1]: A\n', 'basic')
    handle.editor.commands.setTextSelection(handle.editor.state.doc.content.size - 1)
    run(handle)
    await tick()
    const shown: number[] = []
    handle.editor.state.doc.descendants((node, pos) => { if (node.type.name === 'footnote') shown.push(footnoteNumber(handle.editor.state.doc, pos)) })
    expect(shown).toEqual([1, 2])
    expect(await handle.markdown()).toBe('a[^1]b[^2]\n\n[^1]: A\n[^2]: B\n')
  })

  test('a pasted footnote with a used label and the same note stays one note', async () => {
    const handle = await open('a[^1]\n\n[^1]: A\n', 'basic')
    handle.editor.commands.setTextSelection(handle.editor.state.doc.content.size - 1)
    paste(handle, { text: 'b[^1]\n\n[^1]: A' })
    await tick()
    expect(await handle.markdown()).toBe('a[^1]b[^1]\n\n[^1]: A\n')
  })

  test('a Markdown the profile does not allow stays text', async () => {
    const handle = await open('', 'inline')
    paste(handle, { text: '| a | b |\n| - | - |\n| 1 | 2 |' })
    await tick()
    expect(handle.editor.state.doc.textContent).toContain('| a | b |')
  })

  test('an ordinary sentence is left to the browser', async () => {
    const handle = await open('', 'basic')
    expect(paste(handle, { text: 'Ein ganz normaler Satz.' })).toBe(false)
  })
})

describe('a pasted address', () => {
  test('over selected text it makes that text a link and keeps the text', async () => {
    const handle = await open('Siehe unsere Karte\n', 'basic')
    handle.editor.view.dispatch(handle.editor.state.tr.setSelection(TextSelection.create(handle.editor.state.doc, 14, 19)))
    expect(paste(handle, { text: 'https://example.org/karte' })).toBe(true)
    expect(await handle.markdown()).toBe('Siehe unsere [Karte](https://example.org/karte)\n')
  })

  test('on an empty line it becomes a link and tells the UI where', async () => {
    const onUrlPasted = vi.fn()
    const handle = await open('Eins\n\nZwei\n', 'page', { onUrlPasted })
    // The caret in a new empty paragraph after "Eins".
    handle.editor.commands.insertContentAt(6, { type: 'paragraph' })
    handle.editor.commands.setTextSelection(7)
    paste(handle, { text: 'https://example.org/lesen' })
    expect(onUrlPasted).toHaveBeenCalledWith({ url: 'https://example.org/lesen', pos: 6 })
    expect(await handle.markdown()).toContain('<https://example.org/lesen>')
  })

  test('a link card replaces the paragraph with the component that has an href', async () => {
    const handle = await open('Eins\n', 'page')
    const tag = linkCardTag(components)
    expect(tag).toBe('read-more')
    handle.editor.commands.insertContentAt(handle.editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'https://example.org/x', marks: [{ type: 'link', attrs: { href: 'https://example.org/x' } }] }] })
    const pos = handle.editor.state.doc.content.size - handle.editor.state.doc.lastChild!.nodeSize
    expect(makeLinkCard(handle.editor, pos, 'https://example.org/x', tag!)).toBe(true)
    expect(await handle.markdown()).toContain('::read-more{href="https://example.org/x"}')
  })

  test('a registry without a component that takes just an address has no link card', () => {
    expect(linkCardTag(undefined)).toBeUndefined()
    expect(linkCardTag({ box: { kind: 'block', label: 'Box', describe: '', props: {} } } as never)).toBeUndefined()
  })
})

describe('a picture with a caption', () => {
  // Wrong behaviour caught: turning a picture into the figure block left an empty paragraph behind, lost the text around
  // a picture inside a line, or put the block somewhere else.
  test.each([
    ['alone in its paragraph', 'Eins\n\n![Hof](/hof.png)\n\nZwei\n', 'Eins\n\n::figure{src="/hof.png" alt="Hof"}\n::\n\nZwei\n'],
    ['at the start of a line', '![Hof](/hof.png) danach\n', '::figure{src="/hof.png" alt="Hof"}\n::\n\ndanach\n'],
    ['at the end of a line', 'davor ![Hof](/hof.png)\n', 'davor\n\n::figure{src="/hof.png" alt="Hof"}\n::\n'],
    ['inside a line', 'davor ![Hof](/hof.png) danach\n', 'davor\n\n::figure{src="/hof.png" alt="Hof"}\n::\n\ndanach\n'],
  ])('a picture %s becomes the figure block at its place', async (_name, text, markdown) => {
    const handle = await open(text, 'page')
    const tag = figureTag(components)
    expect(tag).toBe('figure')
    let pos = -1
    handle.editor.state.doc.descendants((node, at) => { if (node.type.name === 'image') pos = at })
    const at = makeFigure(handle.editor, pos, tag!, components, 'Hof')
    expect(handle.editor.state.doc.nodeAt(at!)?.attrs.tag).toBe('figure')
    expect(await handle.markdown()).toBe(markdown)
  })
})

describe('the frame of a picture in a text', () => {
  const imageAt = (handle: GinkoRichEditor) => {
    let pos = -1
    handle.editor.state.doc.descendants((node, at) => { if (node.type.name === 'image') pos = at })
    return pos
  }
  // Wrong behaviour caught: a frame chosen in the image menu that is lost on save, a frame that stays in the text after
  // "Original", the menu closing after one choice, and a figure that forgets the shape the picture had.
  test('is written to the text, changed and removed from the menu, and keeps the picture selected', async () => {
    const handle = await open('Eins ![Hof](/hof.png){aspect="4:3" fit="contain"}\n', 'rich')
    const pos = imageAt(handle)
    expect(imageFrameOf(handle.editor.state.doc.nodeAt(pos)!)).toEqual({ aspect: '4:3', fit: 'contain' })
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png){aspect="4:3" fit="contain"}\n')
    setImageFrame(handle.editor, pos, { aspect: '16:9', fit: 'cover' })
    expect(handle.editor.state.selection).toBeInstanceOf(NodeSelection)
    expect(handle.editor.state.selection.from).toBe(pos)
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png){aspect="16:9"}\n')
    setImageFrame(handle.editor, pos, { aspect: undefined, fit: 'contain' })
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png)\n')
  })

  // Wrong behaviour caught: "hide on small screens" from the image menu that is lost on save, that takes the picture's
  // frame with it (or goes when the frame goes), or that stays in the text after it is switched off.
  test('hiding on small screens is written beside the frame and removed alone', async () => {
    const handle = await open('Eins ![Hof](/hof.png){aspect="4:3"}\n', 'rich')
    const pos = imageAt(handle)
    setImageHiddenOnSmall(handle.editor, pos, true)
    expect(imageHiddenOnSmall(handle.editor.state.doc.nodeAt(pos)!)).toBe(true)
    expect(handle.editor.state.selection.from).toBe(pos)
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png){aspect="4:3" hide="small"}\n')
    setImageFrame(handle.editor, pos, { aspect: undefined, fit: 'cover' })
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png){hide="small"}\n')
    setImageHiddenOnSmall(handle.editor, pos, false)
    expect(await handle.markdown()).toBe('Eins ![Hof](/hof.png)\n')
  })

  test('goes with the picture into the figure block', async () => {
    const handle = await open('![Hof](/hof.png){aspect="3:4" fit="contain"}\n', 'page')
    makeFigure(handle.editor, imageAt(handle), 'figure', components, 'Hof')
    expect(await handle.markdown()).toBe('::figure\n```yaml [props]\nsrc: /hof.png\nalt: Hof\naspect: portrait\nfit: contain\n```\n::\n')
  })
})

describe('pictures', () => {
  const png = () => new File([new Uint8Array([1])], 'bild.png', { type: 'image/png' })

  test('a pasted picture goes to the UI, with the position of the caret', async () => {
    const onImageFiles = vi.fn(() => true)
    const handle = await open('Eins\n', 'rich', { onImageFiles })
    expect(paste(handle, { files: [png()] })).toBe(true)
    expect(onImageFiles).toHaveBeenCalledWith([expect.any(File)], handle.editor.state.selection.to)
  })

  test('text copied together with a picture (from Word) is text, not a picture', async () => {
    const onImageFiles = vi.fn(() => true)
    const handle = await open('Eins\n', 'rich', { onImageFiles })
    paste(handle, { files: [png()], text: 'Ein Absatz', html: '<p>Ein Absatz</p>' })
    expect(onImageFiles).not.toHaveBeenCalled()
  })

  test('a profile without pictures does not hand them over', async () => {
    const onImageFiles = vi.fn(() => true)
    const handle = await open('Eins\n', 'basic', { onImageFiles })
    expect(paste(handle, { files: [png()] })).toBe(false)
    expect(onImageFiles).not.toHaveBeenCalled()
  })

  test('the upload place follows the text, becomes the image, and is not in the saved text meanwhile', async () => {
    const handle = await open('Eins\n\nZwei\n', 'rich')
    const { editor } = handle
    expect(startUpload(editor, 'u1', 7)).toBe(true)
    expect(editor.view.dom.textContent).toContain('wird hochgeladen')
    expect(await handle.markdown()).toBe('Eins\n\nZwei\n')
    // Text before the place is typed: the place moves along.
    editor.commands.insertContentAt(1, 'XX')
    expect(finishUpload(editor, 'u1', { src: 'https://cdn.example.org/a.png', alt: '' })).toBe(9)
    expect(isUploading(editor, 'u1')).toBe(false)
    expect(await handle.markdown()).toBe('XXEins\n\n![](https://cdn.example.org/a.png)Zwei\n')
  })

  test('the placeholder shows the text the caller passes', async () => {
    const handle = await open('Eins\n', 'rich')
    startUpload(handle.editor, 'u1', 2, 'uploading …')
    expect(handle.editor.view.dom.textContent).toContain('uploading …')
  })

  test('a failed upload leaves no trace', async () => {
    const handle = await open('Eins\n', 'rich')
    startUpload(handle.editor, 'u1', 2)
    cancelUpload(handle.editor, 'u1')
    expect(handle.editor.view.dom.textContent).not.toContain('wird hochgeladen')
    expect(finishUpload(handle.editor, 'u1', { src: 'https://x.test/a.png', alt: 'a' })).toBeUndefined()
    expect(handle.dirty).toBe(false)
  })
})

describe('problems at the block', () => {
  test('a text in source: each message belongs to the block it is in, with its line', async () => {
    const text = 'Gut.\n\n::script\nx\n::\n\nAuch gut.\n\n::read-more{href="javascript:alert(1)"}\nx\n::\n'
    const problems = await sourceProblems(text, { profile: 'page', components })
    expect(problems.map((p) => [p.index, p.line, p.message])).toEqual([
      [1, 3, '„script“ ist nicht erlaubt.'],
      [3, 9, 'Link ist nicht erlaubt (nur http, https, mailto, tel oder /pfad).'],
    ])
  })

  test('a text without problems has none', async () => {
    expect(await sourceProblems('Alles gut.\n', { profile: 'basic' })).toEqual([])
  })

  test('the open document: a component without its required address, keyed by the top-level block; a picture without description', async () => {
    const handle = await open('Text\n\n::read-more{href="/x"}\nWeiter\n::\n\n![Foto](https://example.org/a.png)\n', 'page')
    expect(docProblems(handle.editor.state.doc, components)).toEqual([])
    handle.editor.commands.command(({ tr }) => {
      tr.doc.descendants((node, pos) => { if (node.type.name === 'component') tr.setNodeMarkup(pos, undefined, { ...node.attrs, props: {} }); if (node.type.name === 'image') tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt: '' }) })
      return true
    })
    const found = docProblems(handle.editor.state.doc, components)
    expect(found.map((p) => [p.index, p.kind, p.message])).toEqual([
      [1, 'component', 'Link fehlt.'],
      [2, 'image', 'Dem Bild fehlt die Beschreibung.'],
    ])
    // The same problems carry a catalog key, so the Studio can say them in its language.
    expect(found.map((p) => [p.key, p.params, coreMessage('en', p.key, p.params)])).toEqual([
      ['editor.prop.missing', { label: 'Link' }, 'Link is missing.'],
      ['editor.problem.imageNoDescription', undefined, 'The image has no description.'],
    ])
    // Each problem points at its own node: "Beheben" opens that one. The picture sits inside a paragraph.
    expect(found.map((p) => handle.editor.state.doc.nodeAt(p.pos)?.type.name)).toEqual(['component', 'image'])
  })

  // Wrong behaviour caught: "Beheben" at a figure inside a column opened the settings of the column around it.
  test('a problem inside a container points at the inner block, not at the block around it', async () => {
    const handle = await open('::::layout\n:::column\n::figure{src="/a.png" alt="A"}\n::\n:::\n::::\n', 'page')
    handle.editor.commands.command(({ tr }) => {
      tr.doc.descendants((node, pos) => { if (node.type.name === 'component' && node.attrs.tag === 'figure') tr.setNodeMarkup(pos, undefined, { ...node.attrs, props: { src: '/a.png' } }) })
      return true
    })
    const found = docProblems(handle.editor.state.doc, components)
    expect(found.map((p) => handle.editor.state.doc.nodeAt(p.pos)?.attrs.tag)).toEqual(['figure'])
  })

  test('a tag the registry does not have: key and params, English from the catalog', async () => {
    const handle = await open('::read-more{href="/x"}\nWeiter\n::\n', 'page')
    handle.editor.commands.command(({ tr }) => { tr.doc.descendants((node, pos) => { if (node.type.name === 'component') tr.setNodeMarkup(pos, undefined, { ...node.attrs, tag: 'nope' }) }); return true })
    const [problem] = docProblems(handle.editor.state.doc, components)
    expect([problem!.message, problem!.key, problem!.params]).toEqual(['„nope“ gibt es hier nicht.', 'editor.component.unknown', { tag: 'nope' }])
    expect(coreMessage('en', problem!.key, problem!.params)).toBe('“nope” does not exist here.')
  })

  test('the reasons for source mode carry a key too', async () => {
    const handle = await createGinkoEditor({ text: '::script\nx\n::\n', profile: 'page', components })
    expect(handle.problemMessages.map((p) => p.message)).toEqual(handle.problems)
    expect(handle.problemMessages[0]!.key).toBe('markdown.tagBlocked')
  })
})
