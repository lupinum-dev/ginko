// The preview's listener (SPEC 8 "Vorschau"). The preview page (preview.vue) starts it, so no other page carries its
// code. It listens on the window, not in the page's lifetime: the preview page is replaced by the target route after
// the first bundle, and the listener keeps working there.
// It also draws the marks of the Studio's website view (checkpoint 4 slice 6): elements a site marked with `v-ginko`
// (`data-ginko="<id>"`), outlined for the bricks the Studio names, and reported when clicked. This code stays here,
// in the preview page's chunk: a visitor's scripts never hold it.
import { clearError, navigateTo, useError } from '#imports'
import type { NuxtApp } from '#app'
import type { Ref } from 'vue'
import schema from '#ginko/schema'
import { bundleFits, isBundle, knownBricks, withFileBricks, type Bundle, type Locale } from '../../internal.ts'
// Directly, not through the plugin or the directive: those reach every visitor.
import { readPreviewMessage, type MarksMessage } from '../../internal.ts'
import { localeOfPath } from './locale.ts'
import type { GinkoPublicConfig } from './shared.ts'

let listening = false

/**
 * Preview messages (SPEC 8 "Vorschau"). Only the platform's frame (source and origin) may send a bundle
 * for the session and locale the preview page announced, with the field being edited (`focus`: its text, which the
 * page outlines where it shows it, and its label), or `ginko:focus` alone when another field gets the focus, or
 * `ginko:marks` (which marks to outline).
 * Links are cancelled and reported to the platform; with `follow` (the website view) the frame follows a link into a
 * page of its own language itself and reports where it is (`ginko:at`).
 * Once per page load: a second call does nothing.
 */
export function listenToPlatform(
  nuxtApp: NuxtApp,
  config: GinkoPublicConfig,
  bundles: Ref<Partial<Record<Locale, Bundle>>>,
  preview: Ref<{ session: string; locale: Locale } | null>,
) {
  if (listening) return
  listening = true
  const origin = config.platform ? new URL(config.platform).origin : ''
  const tell = (message: Record<string, unknown>) => {
    const state = preview.value
    if (state && origin) window.parent.postMessage({ ...message, session: state.session }, origin)
  }
  const marks = markDrawer((path, count) => tell({ type: 'ginko:at', path, marks: count }))
  window.addEventListener('message', (event) => {
    const state = preview.value
    if (!state || !origin || event.source !== window.parent || event.origin !== origin) return
    const message = readPreviewMessage(event.data)
    if (!message || message.session !== state.session) return
    if (message.type === 'ginko:focus') {
      if (message.site === config.site) {
        focus = focusOf(message)
        outline(true)
      }
      return
    }
    if (message.type === 'ginko:marks') {
      if (message.site === config.site) marks.show(message)
      return
    }
    if (message.type !== 'ginko:preview' || message.site !== config.site || message.locale !== state.locale || !isBundle(message.bundle) || !bundleFits(message.bundle, schema)) return
    focus = focusOf(message.focus)
    follow = message.follow === true
    const platform = knownBricks(message.bundle, schema)
    const locale = state.locale
    // The platform sends only its own bricks; file bricks come from the site, as in `loadBundle`.
    // If the site's file route fails, the preview still shows the platform's bricks.
    void filesOf(locale).then((files) => {
      if (preview.value?.session !== state.session) return
      bundles.value = { ...bundles.value, [locale]: withFileBricks(platform, files, schema) }
      marks.ids(platform)
      // A draft without the entry at this address showed the 404 page. The Studio sends every draft into the same
      // frame, and only a navigation clears a fatal error, so each new draft clears it and the page renders again.
      void nuxtApp.runWithContext(() => (useError().value ? clearError() : undefined))
      // The page renders the new bundle: the outline follows the edited text (without scrolling again), the marks too.
      setTimeout(() => {
        outline(false)
        marks.apply()
      }, 60)
    })
  })
  const fileBundles: Partial<Record<Locale, Promise<Bundle | undefined>>> = {}
  const filesOf = (locale: Locale) => (fileBundles[locale] ??= config.sources.files ? $fetch<Bundle>(`/__ginko/files/${locale}.json`).catch(() => undefined) : Promise.resolve(undefined))
  // Middle click (button 1) opens a link in a new tab, so it is intercepted like a plain click.
  const intercept = (event: MouseEvent) => {
    const state = preview.value
    if (!state || (event.type === 'auxclick' && event.button !== 1) || !(event.target instanceof Element)) return
    // A click inside a mark (the innermost one) opens its tasks in the Studio, and does nothing else on the page.
    const mark = marks.at(event.target)
    if (mark) {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type === 'click') tell({ type: 'ginko:mark', id: mark })
      return
    }
    const link = event.target.closest('a[href]')
    if (!link) return
    event.preventDefault()
    const url = new URL(link.getAttribute('href') ?? '', location.href)
    if (url.origin !== location.origin) {
      // The website view opens another site in a new tab; the editor's preview stays where it is.
      if (follow && /^https?:$/.test(url.protocol)) window.open(url.href, '_blank', 'noopener')
      return
    }
    const path = url.pathname + url.search + url.hash
    // In the frame's language and a page of this site: the frame follows (the bundle it holds fits). Else the Studio
    // opens it, with the bundle of that language.
    if (follow && localeOfPath(url.pathname) === state.locale && nuxtApp.$router.resolve(path).matched.length > 0) void nuxtApp.runWithContext(() => navigateTo(path))
    else tell({ type: 'ginko:navigate', path })
  }
  document.addEventListener('click', intercept, true)
  document.addEventListener('auxclick', intercept, true)
  // Enter and Space on a focused mark act as a click on it.
  document.addEventListener('keydown', (event) => {
    if ((event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof Element)) return
    const mark = marks.on(event.target)
    if (!mark) return
    event.preventDefault()
    event.stopImmediatePropagation()
    tell({ type: 'ginko:mark', id: mark })
  }, true)
  // The outline follows the page: a new route, images that load, a narrower window. The marks follow a new route.
  nuxtApp.hook('page:finish', () => {
    outline(false)
    marks.apply()
  })
  new ResizeObserver(() => outline(false)).observe(document.body)
}

/** The website view: the frame follows links of its own language (set by each `ginko:preview`). */
let follow = false

// The frame inside a mark stays 2px wide (a parent with overflow hidden cannot clip it away, and it covers no more of the
// first letters); a hovered or selected mark gets its extra strength outside, as a shadow.
const MARK_STYLE = `[data-ginko-on]{outline:2px solid #047857;outline-offset:-2px;cursor:pointer}
[data-ginko-on]:hover,[data-ginko-on]:focus-visible{box-shadow:0 0 0 1px #047857;background-color:rgba(4,120,87,.06)}
[data-ginko-sel]{box-shadow:0 0 0 2px #047857;background-color:rgba(4,120,87,.1)}`

/**
 * The marks. An element counts when it carries `data-ginko`, its id belongs to a brick the Studio named (an item of a
 * collection, or a single by its key) and that brick comes from the platform (never a file brick: the Studio has no
 * task on it). Counting elements get `data-ginko-on` (the selected one also `data-ginko-sel`), drawn by one style
 * element, and `tabindex="0"` unless they have one. Nothing is guessed from text or class names.
 * `report(path, count)` runs when the page or the number of counting elements changes.
 */
function markDrawer(report: (path: string, count: number) => void) {
  let shown: Pick<MarksMessage, 'on' | 'bricks' | 'selected'> = { on: false, bricks: [] }
  let platform: Bundle | undefined
  let counting = new Set<string>()
  let style: HTMLStyleElement | undefined
  let observer: MutationObserver | undefined
  let queued = false
  let last = ''
  // Elements that got their tabindex from a mark: only those lose it again.
  const focusable = new WeakSet<Element>()

  const idsOf = () => {
    const ids = new Set<string>()
    for (const name of shown.on ? shown.bricks : []) {
      const brick = Object.hasOwn(platform?.bricks ?? {}, name) && schema.bricks[name]?.source !== 'files' ? platform!.bricks[name] : undefined
      if (brick?.kind === 'collection') for (const item of brick.items) ids.add(item.id)
      else if (brick?.kind === 'single') ids.add(name)
    }
    return ids
  }

  const apply = () => {
    queued = false
    let count = 0
    for (const el of document.querySelectorAll('[data-ginko]')) {
      const id = el.getAttribute('data-ginko') ?? ''
      const on = counting.has(id)
      count += on ? 1 : 0
      el.toggleAttribute('data-ginko-on', on)
      el.toggleAttribute('data-ginko-sel', on && id === shown.selected)
      if (on && !el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0')
        focusable.add(el)
      } else if (!on && focusable.has(el)) {
        el.removeAttribute('tabindex')
        focusable.delete(el)
      }
    }
    const path = location.pathname + location.search + location.hash
    if (/^\/__ginko(\/|$)/.test(location.pathname) || `${path} ${count}` === last) return
    last = `${path} ${count}`
    report(path, count)
  }

  const restart = () => {
    counting = idsOf()
    if (shown.on && !style) {
      style = document.createElement('style')
      style.dataset.ginkoMarks = ''
      style.textContent = MARK_STYLE
      document.head.append(style)
      // A list that grows, a page section that renders later: marks added or changed after this are drawn too.
      // Only `data-ginko` is watched, so the attributes written here never wake it.
      observer = new MutationObserver(() => {
        if (!queued) setTimeout(apply, 0)
        queued = true
      })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ginko'] })
    } else if (!shown.on && style) {
      style.remove()
      style = undefined
      observer?.disconnect()
      observer = undefined
    }
    apply()
  }

  return {
    show(message: MarksMessage) {
      shown = { on: message.on, bricks: message.bricks, selected: message.selected }
      restart()
    },
    ids(bundle: Bundle) {
      platform = bundle
      counting = idsOf()
    },
    apply,
    /** The id of the innermost counting mark around `el`. */
    at: (el: Element) => (shown.on ? el.closest('[data-ginko-on]')?.getAttribute('data-ginko') ?? undefined : undefined),
    /** The id of `el` when it is a counting mark itself. */
    on: (el: Element) => (shown.on && el.hasAttribute('data-ginko-on') ? el.getAttribute('data-ginko') ?? undefined : undefined),
  }
}

/**
 * The field being edited in the Studio: its text and label, and the scale the Studio draws this page at (`zoom`), so
 * the outline and its label keep their size there. Empty text = nothing to outline.
 */
let focus = { text: '', label: '', zoom: 1 }
let shownFor: Element | undefined
let box: HTMLDivElement | undefined

function focusOf(value: unknown) {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const zoom = typeof v.zoom === 'number' && Number.isFinite(v.zoom) ? Math.min(1, Math.max(0.2, v.zoom)) : 1
  return { text: typeof v.text === 'string' ? v.text : '', label: typeof v.label === 'string' ? v.label : '', zoom }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Outlines the element that shows the edited text: the deepest element whose text contains it, inside `main` before
 * header and footer (the site name also stands in the header). The outline is a box laid over the page, so the site's
 * own styles and DOM stay untouched. A text shown nowhere (formatted numbers, a field the page does not show) gets
 * no outline. `scroll`: bring it into view when it is a new element.
 */
function outline(scroll: boolean) {
  const needle = squash(focus.text).slice(0, 80)
  const target = needle.length >= 3 ? findText(needle) : undefined
  if (!target) {
    box?.remove()
    box = undefined
    shownFor = undefined
    return
  }
  if (!box) {
    box = document.createElement('div')
    box.setAttribute('aria-hidden', 'true')
    box.dataset.ginkoFocus = ''
    // The Studio's accent colour, on any site.
    Object.assign(box.style, { position: 'absolute', zIndex: '2147483647', pointerEvents: 'none', outlineStyle: 'solid', outlineColor: '#047857', transition: 'top .12s, left .12s, width .12s, height .12s' })
    const tag = document.createElement('span')
    Object.assign(tag.style, { position: 'absolute', bottom: '100%', background: '#047857', color: '#fff', fontFamily: 'system-ui, sans-serif', fontWeight: '600', lineHeight: '1.4', whiteSpace: 'nowrap' })
    box.append(tag)
    document.body.append(box)
  }
  const rect = target.getBoundingClientRect()
  const px = (n: number) => `${n / focus.zoom}px`
  Object.assign(box.style, { top: `${rect.top + window.scrollY}px`, left: `${rect.left + window.scrollX}px`, width: `${rect.width}px`, height: `${rect.height}px`, borderRadius: px(4), outlineWidth: px(2), outlineOffset: px(3) })
  // At the right end: text starts on the left, so the label covers less of what stands above it.
  Object.assign((box.firstChild as HTMLSpanElement).style, { right: px(-5), marginBottom: px(5), padding: `${px(1)} ${px(6)}`, borderRadius: px(4), fontSize: px(12) })
  ;(box.firstChild as HTMLSpanElement).textContent = focus.label
  ;(box.firstChild as HTMLSpanElement).style.display = focus.label ? '' : 'none'
  if (scroll && target !== shownFor && (rect.top < 0 || rect.bottom > window.innerHeight)) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
    setTimeout(() => outline(false), still ? 0 : 400)
  }
  shownFor = target
}

function findText(needle: string): Element | undefined {
  const lower = needle.toLowerCase()
  const holds = (el: Element) => squash(el.textContent ?? '').toLowerCase().includes(lower)
  for (const root of [document.querySelector('main'), document.body]) {
    if (!root || !holds(root)) continue
    let el: Element = root
    // Down to the deepest child that still holds the whole text.
    for (;;) {
      const next = [...el.children].find((child) => !(child instanceof HTMLElement && child.dataset.ginkoFocus !== undefined) && holds(child))
      if (!next) return el
      el = next
    }
  }
  return undefined
}
