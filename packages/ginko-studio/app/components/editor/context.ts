// What the editor parts share without props: the site's component registry, and a tick for toolbar state.
import type { ComponentRegistry } from '@lupinum/ginko/internal'
import type { FileImages } from '@lupinum/ginko-editor'
import type { Editor } from '@tiptap/core'
import { useI18n } from '#imports'
import { reactive, ref, watch, type InjectionKey, type Ref } from 'vue'

/**
 * Provided once per site (the layout) or entry form: the component registry of the schema, as a getter.
 * Without it, no component appears in the slash menu.
 */
export const EDITOR_COMPONENTS: InjectionKey<() => ComponentRegistry | undefined> = Symbol('ginko:editor-components')

/**
 * Provided once per site (the layout): what a link can point to on the site itself. `pages`: the static pages with
 * their path per language; `routed`: the collections whose entries have their own page. Picked targets are stored as
 * route links (`$page.<key>`, `$<brick>.<entry id>`), which the site turns into the page address of each language.
 */
export interface LinkTargets { pages: Record<string, Partial<Record<string, string>>>; routed: string[]; /** The site's own host (`schema.url`). */ host?: string }
export const EDITOR_LINK_TARGETS: InjectionKey<() => LinkTargets | undefined> = Symbol('ginko:editor-link-targets')
/**
 * True when a link leads to another host, so the link dialog ticks "open in a new tab" by itself: a web address whose
 * host is not the site's (`www.` aside). A page of the site, an anchor, a mail or phone link stays in the tab.
 */
export function opensElsewhere(href: string, host: string | undefined): boolean {
  if (!/^https?:\/\//i.test(href)) return false
  const bare = (name: string) => name.toLowerCase().replace(/^www\./, '')
  try { return !host || bare(new URL(href).hostname) !== bare(host) } catch { return false }
}

/** A typed address, mail or phone is no search: the page list (LinkTargetList) stays away for it. */
export const LOOKS_LIKE_ADDRESS = /^(https?:|mailto:|tel:|www\.|[/#$])|@|^\S+\.[a-z]{2,}(\/|$)/i

/** Provided by a Markdown editor for its parts (component settings): the library files of its pictures, and the language of the text. */
export interface EditorFiles { images: FileImages; locale: () => string }
export const EDITOR_FILES: InjectionKey<EditorFiles> = Symbol('ginko:editor-files')

/**
 * Provided by a Markdown editor for its parts (the settings of a block): how much of the window its sticky bars cover
 * right now, in px. `top` is the Studio's top bar and the toolbar under it; `bottom` is the toolbar docked on a phone.
 */
export interface EditorBars { top: number; bottom: number }
export const EDITOR_BARS: InjectionKey<() => EditorBars> = Symbol('ginko:editor-bars')

/** Rises after every transaction of `editor`; read it inside a computed to make it follow the selection. */
export function useEditorTick(editor: () => Editor | undefined): Ref<number> {
  const tick = ref(0)
  watch(editor, (current, _before, onCleanup) => {
    if (!current) return
    const bump = () => { tick.value++ }
    current.on('transaction', bump)
    onCleanup(() => current.off('transaction', bump))
  }, { immediate: true })
  return tick
}

/** A touch screen: the bubble menu stays away (it would sit under the finger and the system's own selection menu). */
/**
 * For a popup of the toolbar (the block menu, the link box): focus that moves into the text while it is open does not
 * close it and goes back into the popup. TipTap's focus command focuses the text again a frame later (on Android at once
 * and once more then), so a focus from the step before could land after the popup had opened and close it; the next
 * Escape then reached the task sheet and asked "Änderungen verwerfen?". A click in the text still closes the popup: that
 * is a pointer-down outside, which closes it before this runs.
 */
export function keepOpenOnTextFocus(editor: () => Editor, open: () => boolean) {
  return (event: CustomEvent<{ originalEvent: FocusEvent }>) => {
    const { target, relatedTarget } = event.detail.originalEvent
    if (!open() || !(target instanceof Node) || !editor().view.dom.contains(target)) return
    event.preventDefault()
    if (relatedTarget instanceof HTMLElement && relatedTarget.isConnected) relatedTarget.focus()
  }
}

export const isCoarsePointer = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

/** A pointer that can hover (mouse, trackpad): the drag handle at a block needs it; phones keep plain editing. */
export const canHover = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover)').matches

const IS_APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** The prefix of a shortcut hint: `⌘` on Apple systems, else the word for the Control key in the person's language. Call in setup. */
export function useModKey(): () => string {
  const { t } = useI18n()
  return () => (IS_APPLE ? '⌘' : t('editor.modCtrl'))
}

/**
 * Whether the inline component `tag` takes no text of its own, so the editor shows it as a chip (a fact). Decided by
 * its definition, never by the node's current content: a badge whose last letter is deleted stays a text box. A
 * component takes text when its example has some (`:badge[neu]`, not `:fact{name="…"}`).
 */
export function isChip(components: ComponentRegistry | undefined, tag: string): boolean {
  const def = components && Object.hasOwn(components, tag) ? components[tag] : undefined
  return def !== undefined && !/\[[^\]]*\]/.test(def.editor?.example ?? '')
}

/** Asks the node view at `pos` to open its settings popover; `missing` = the required props to show first (after an insert). */
export interface SettingsRequest { pos: number; missing: string[] }

/** Shared by the editor and the node views of its components: the slash menu and the keyboard ask, the node view opens. */
export const createSettingsBus = () => reactive<{ request: SettingsRequest | null }>({ request: null })
export type SettingsBus = ReturnType<typeof createSettingsBus>
