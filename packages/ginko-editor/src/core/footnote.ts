// The footnote node: an inline atom for a `[^label]` reference that holds the note's Markdown source (see ./convert.ts).
// One note per label: a label used twice is two nodes with the same note, and an edit changes both. The number a
// reader sees follows the order of first use; the UI counts it (`footnoteNumber`), the text keeps the label.
import { Node } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    footnote: {
      /** A new footnote at the cursor, with the next free number as its label. */
      insertFootnote: (note?: string) => ReturnType
      /** The note of the footnote at `pos`, for every reference with its label. */
      updateFootnote: (pos: number, note: string) => ReturnType
      /** Removes the reference at `pos`; its note goes with the last reference of its label. */
      removeFootnote: (pos: number) => ReturnType
    }
  }
  interface Storage {
    /**
     * `inserted`: the label of the footnote `insertFootnote` has just made, until its node view takes it. Only that
     * one opens its note by itself; a text that opens with an empty note moves no focus.
     */
    footnote: { inserted: string | null }
  }
}

function footnotesOf(doc: PmNode): Array<{ node: PmNode; pos: number }> {
  const list: Array<{ node: PmNode; pos: number }> = []
  doc.descendants((node, pos) => { if (node.type.name === 'footnote') list.push({ node, pos }) })
  return list
}

/** The number a reader sees for the footnote at `pos`: its label's place in the order of first use, from 1. */
export function footnoteNumber(doc: PmNode, pos: number): number {
  const labels: string[] = []
  let label: string | undefined
  for (const f of footnotesOf(doc)) {
    if (!labels.includes(f.node.attrs.label)) labels.push(f.node.attrs.label)
    if (f.pos === pos) label = f.node.attrs.label
  }
  return label === undefined ? 0 : labels.indexOf(label) + 1
}

/**
 * One label, one note: after a change that leaves a label with two different notes (a sentence with `[^1]` pasted
 * into a text that has its own `[^1]`), the note the text had before keeps the label (else the first one in the text)
 * and each other note moves to the next free number. The same label with the same note stays one note.
 */
const oneNotePerLabel = new Plugin({
  key: new PluginKey('footnoteLabels'),
  appendTransaction(transactions, before, after) {
    if (!transactions.some((t) => t.docChanged)) return null
    const had = new Map(footnotesOf(before.doc).map((f) => [f.node.attrs.label as string, f.node.attrs.note as string]))
    const now = footnotesOf(after.doc)
    const notesOf = new Map<string, string[]>()
    for (const f of now) {
      const notes = notesOf.get(f.node.attrs.label) ?? []
      if (!notes.includes(f.node.attrs.note)) notes.push(f.node.attrs.note)
      notesOf.set(f.node.attrs.label, notes)
    }
    if ([...notesOf.values()].every((notes) => notes.length === 1)) return null
    let next = Math.max(0, ...now.map((f) => Number(f.node.attrs.label)).filter(Number.isInteger))
    const moved = new Map<string, string>() // `label\0note` → new label
    const tr = after.tr
    for (const f of now) {
      const { label, note } = f.node.attrs as { label: string; note: string }
      const notes = notesOf.get(label)!
      if (notes.length === 1) continue
      const keeper = had.has(label) && notes.includes(had.get(label)!) ? had.get(label)! : notes[0]
      if (note === keeper) continue
      const key = `${label}\0${note}`
      if (!moved.has(key)) moved.set(key, String(++next))
      tr.setNodeMarkup(f.pos, undefined, { ...f.node.attrs, label: moved.get(key) })
    }
    return tr
  },
})

export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { label: { default: '1', rendered: false }, note: { default: '', rendered: false } }
  },
  parseHTML() {
    return [{ tag: 'sup[data-ginko-footnote]', getAttrs: (el: HTMLElement) => ({ label: el.getAttribute('data-ginko-footnote') ?? '1', note: el.getAttribute('title') ?? '' }) }]
  },
  renderHTML({ node }) { return ['sup', { 'data-ginko-footnote': node.attrs.label, title: node.attrs.note }, node.attrs.label] },
  addProseMirrorPlugins() {
    return [oneNotePerLabel]
  },
  addStorage() {
    return { inserted: null as string | null }
  },
  addCommands() {
    return {
      insertFootnote: (note = '') => ({ state, commands }) => {
        const used = footnotesOf(state.doc).map((f) => Number(f.node.attrs.label)).filter(Number.isInteger)
        const label = String(Math.max(0, ...used) + 1)
        this.storage.inserted = label
        return commands.insertContent({ type: this.name, attrs: { label, note } })
      },
      updateFootnote: (pos, note) => ({ state, tr, dispatch }) => {
        const label = state.doc.nodeAt(pos)?.attrs.label
        if (label === undefined) return false
        if (dispatch) for (const f of footnotesOf(state.doc)) if (f.node.attrs.label === label) tr.setNodeMarkup(f.pos, undefined, { ...f.node.attrs, note })
        return true
      },
      removeFootnote: (pos) => ({ state, tr, dispatch }) => {
        const node = state.doc.nodeAt(pos)
        if (node?.type.name !== this.name) return false
        if (dispatch) tr.delete(pos, pos + node.nodeSize)
        return true
      },
    }
  },
})
