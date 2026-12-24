// The messages between the Studio and a site's preview frame (SPEC 8 "Vorschau", checkpoint 4 slice 6): one type and
// one checker per message, used by the site's listener, the Studio's PreviewPane and the e2e test double. A checker
// says whether a value has the message's shape; who may send it (window, origin, session) each side checks itself.
// A message that fails its checker is ignored, never half read.

/** What the edited field shows: its text, its label, and the scale the Studio draws the page at. */
export interface PreviewFocus { text?: string; label?: string; zoom?: number }

/**
 * Site → Studio: the preview page is ready for a bundle. `can`: what this site package can do beyond the bundle
 * (`marks`); absent on an older site package. Unknown words are kept, so a newer site package does not fail an older Studio.
 */
export interface ReadyMessage { type: 'ginko:ready'; session: string; can?: readonly string[] }
/**
 * Studio → site: the bundle to show (its shape is checked with `isBundle` and the site's schema). `follow`: the frame
 * follows links by itself (the website view); absent in the editor's preview, where every link is reported.
 */
export interface PreviewMessage { type: 'ginko:preview'; session: string; site: string; locale: string; bundle: object; focus?: PreviewFocus; follow?: true }
/** Studio → site: another field got the focus. */
export interface FocusMessage extends PreviewFocus { type: 'ginko:focus'; session: string; site: string }
/** Site → Studio: a link to this path was clicked; the Studio opens it (a new frame). */
export interface NavigateMessage { type: 'ginko:navigate'; session: string; path: string }
/** Studio → site: outline the marked elements of these bricks (`on`), `selected` stronger; `on: false` removes them all. */
export interface MarksMessage { type: 'ginko:marks'; session: string; site: string; on: boolean; bricks: readonly string[]; selected?: string }
/** Site → Studio: the person clicked a mark, or pressed Enter or Space on it. `id`: its entry's id, or a single's key. */
export interface MarkMessage { type: 'ginko:mark'; session: string; id: string }
/** Site → Studio: the frame shows this path now, with this many outlined marks. */
export interface AtMessage { type: 'ginko:at'; session: string; path: string; marks: number }

export type PreviewFrameMessage = ReadyMessage | PreviewMessage | FocusMessage | NavigateMessage | MarksMessage | MarkMessage | AtMessage

type Fields = Record<string, unknown>
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextOr = (value: unknown) => value === undefined || isText(value)
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const isFocus = (value: Fields) => isTextOr(value.text) && isTextOr(value.label) && (value.zoom === undefined || typeof value.zoom === 'number')
/** A site path: starts with one slash, never two (another host). The Studio checks a path from its address with it too. */
export const isSitePath = (value: unknown): value is string => isText(value) && value.startsWith('/') && !value.startsWith('//')

/** One checker per message type: the fields beside `type` and `session`. */
const CHECKS: { [T in PreviewFrameMessage['type']]: (m: Fields) => boolean } = {
  'ginko:ready': (m) => m.can === undefined || isTexts(m.can),
  'ginko:preview': (m) => isText(m.site) && isText(m.locale) && typeof m.bundle === 'object' && m.bundle !== null
    && (m.focus === undefined || (typeof m.focus === 'object' && m.focus !== null && isFocus(m.focus as Fields))) && (m.follow === undefined || m.follow === true),
  'ginko:focus': (m) => isText(m.site) && isFocus(m),
  'ginko:navigate': (m) => isSitePath(m.path),
  'ginko:marks': (m) => isText(m.site) && typeof m.on === 'boolean' && isTexts(m.bricks) && isTextOr(m.selected),
  'ginko:mark': (m) => isText(m.id) && m.id !== '',
  'ginko:at': (m) => isSitePath(m.path) && Number.isInteger(m.marks) && (m.marks as number) >= 0,
}

/** The message `data` is, when it has the shape of one of the preview messages; else undefined. */
export function readPreviewMessage(data: unknown): PreviewFrameMessage | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const m = data as Fields
  const check = Object.hasOwn(CHECKS, m.type as string) ? CHECKS[m.type as PreviewFrameMessage['type']] : undefined
  return check && isText(m.session) && check(m) ? (m as unknown as PreviewFrameMessage) : undefined
}

/** `readPreviewMessage`, narrowed to one type: the message when `data` is a valid message of that type. */
export function previewMessageOf<T extends PreviewFrameMessage['type']>(data: unknown, type: T): Extract<PreviewFrameMessage, { type: T }> | undefined {
  const message = readPreviewMessage(data)
  return message?.type === type ? (message as Extract<PreviewFrameMessage, { type: T }>) : undefined
}
