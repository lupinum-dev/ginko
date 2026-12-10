<!-- The site preview (UI.md 4, SPEC 8 "Vorschau"): the site's /__ginko/preview in an iframe, fed by
     message with a bundle the core builds from the stored entries plus the unsaved form values.
     Nothing reaches production; the preview page never fetches. The frame renders the site at a screen width
     (phone 390px to desktop 1920px) and is scaled down to the pane, so a narrow pane still shows the whole page. At
     actual size it is not scaled and the pane scrolls instead.
     The website view (slice 6) feeds it a ready bundle instead (`online`, what visitors see): the frame follows links,
     draws the marks it is told, and reports a click on a mark and the page it went to. -->
<script setup lang="ts">
import type { Json, Locale } from '@lupinum/ginko'
import { readPreviewMessage, servedBundle, todayIn, withIcons, type Bundle, type FileInfo, type FocusMessage, type MarksMessage, type PreviewMessage, type Schema, type StoredEntry } from '@lupinum/ginko/internal'
import type { Entry } from '../composables/useSiteData'
import type { Data } from '../utils/content'
import { siteOrigin } from '../utils/origin'
import { useIcons } from './fields/icons'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { useElementSize } from '@vueuse/core'
import { LaptopIcon, Maximize2Icon, MonitorIcon, SmartphoneIcon, SquareArrowOutUpRightIcon, TabletIcon, XIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'

const props = defineProps<{
  site: { slug: string; url: string; previewOrigins: string[]; schemaRev: number; contentRev: number }
  schema: Schema
  /** Undefined while they load: nothing is sent before, or the site would show without its entries. */
  entries: Entry[] | undefined
  /**
   * The form being edited: its brick, its entry (none = new), the unsaved values, and the keys of the fields it holds. A
   * cleared field has no key in `data`, so for these keys the stored value never shows through.
   */
  editing?: { brick: string; entry?: string; data: Data; fields: string[] }
  locale: Locale
  /** The page to show first; undefined while the entry has no page to show (see `notice`). */
  path?: string
  /** Shown in place of the page while `path` is undefined: why there is none (no address yet, not translated). */
  notice?: string
  files?: (id: string) => FileInfo | undefined
  /** Changes when the files behind `files` change (an upload became ready), so the bundle is sent again. */
  revision?: string
  /** Docked beside the form on a wide screen (flush with the panel, a close button); else a card under the form. */
  docked?: boolean
  /** The field being edited: the page outlines where it shows `text`, with the field's label. */
  focus?: { path: string; text: string; label: string }
  /** A ready bundle sent as it is, in place of one built from `entries` and `editing` (the website view). */
  online?: Bundle
  /** The frame follows links itself and reports the page it went to (`at`). */
  follow?: boolean
  /** The marks the frame draws: on or off, the bricks outlined, the selected entry. */
  marks?: { on: boolean; bricks: string[]; selected?: string }
}>()
const emit = defineEmits<{
  close: []
  /** The site answered; `can` lists what it supports ('marks'). */
  ready: [can: readonly string[]]
  /** A click on a mark: the entry's id (a single: its brick key). */
  mark: [id: string]
  /** The frame is at another page (it followed a link), with the number of marks there. */
  at: [path: string, marks: number]
  /** The frame wants a page in another language: it is loaded anew. */
  navigate: [path: string]
}>()

const { t } = useI18n()
/** A local platform previews the local site; a hosted one the site's own URL. */
const platformHost = useRequestURL().hostname
const origin = computed(() => siteOrigin(props.site, platformHost))

const session = ref(crypto.randomUUID())
/** The page shown; `loaded` is the one the frame was loaded with (a following frame goes on from there without a reload). */
const path = ref(props.path)
const loaded = ref(props.path)
watch(session, () => { loaded.value = path.value })
watch(() => props.path, (p) => {
  // The page holding a following frame names the page the frame went to itself: no reload.
  if (props.follow && p === path.value) return
  path.value = p
  session.value = crypto.randomUUID()
})
const src = computed(() => `${origin.value}/__ginko/preview?path=${encodeURIComponent(loaded.value ?? '')}&locale=${props.locale}&session=${session.value}`)
const frame = ref<HTMLIFrameElement | null>(null)
const ready = ref(false)
/** No `ginko:ready` in time: the site is down, refuses framing, or has no preview route. The owner gets a way out. */
const stuck = ref(false)
const READY_MS = 8000
let readyTimer: ReturnType<typeof setTimeout> | undefined
function waitForReady() {
  clearTimeout(readyTimer)
  stuck.value = false
  readyTimer = setTimeout(() => { if (!ready.value) stuck.value = true }, READY_MS)
}
const siteHref = computed(() => `${origin.value}${path.value}`)

/**
 * The screen the site is drawn for, remembered per browser. Without a choice: the laptop width, or the phone one
 * when the pane is too narrow for a laptop page to stay readable (scale under about 0.4).
 */
const DEVICE = 'ginko:preview-screen'
const SCREENS = {
  phone: { width: 390, icon: SmartphoneIcon },
  tablet: { width: 768, icon: TabletIcon },
  laptop: { width: 1280, icon: LaptopIcon },
  desktop: { width: 1920, icon: MonitorIcon },
} as const
type Device = keyof typeof SCREENS
const DEVICES = Object.keys(SCREENS) as Device[]
const chosen = ref<Device>()
/** Actual size: one site pixel per screen pixel, the pane scrolls. Otherwise the page is scaled to the pane's width. */
const ACTUAL = 'ginko:preview-actual'
const actual = ref(false)
onMounted(() => {
  try {
    const d = localStorage.getItem(DEVICE)
    if (d && d in SCREENS) chosen.value = d as Device
    actual.value = localStorage.getItem(ACTUAL) === '1'
  } catch { /* no choice yet */ }
})
function pick(d: Device) {
  chosen.value = d
  try { localStorage.setItem(DEVICE, d) } catch { /* not remembered */ }
}
function toggleActual() {
  actual.value = !actual.value
  try { localStorage.setItem(ACTUAL, actual.value ? '1' : '0') } catch { /* not remembered */ }
}
const stage = ref<HTMLElement | null>(null)
const { width: stageWidth, height: stageHeight } = useElementSize(stage)
const device = computed<Device>(() => chosen.value ?? (stageWidth.value && stageWidth.value < 520 ? 'phone' : 'laptop'))
const width = computed(() => SCREENS[device.value].width)
/** The scale that fits the page into the pane's width (never up). */
const fit = computed(() => (stageWidth.value ? Math.min(1, stageWidth.value / width.value) : 1))
/** Actual size only matters when the page is wider than the pane. */
const canScroll = computed(() => fit.value < 1)
const scale = computed(() => (actual.value && canScroll.value ? 1 : fit.value))
/** A page narrower than the pane stands in it with room around it (`py-4`). */
const padded = computed(() => device.value !== 'laptop' && device.value !== 'desktop' && fit.value === 1)
const frameStyle = computed(() => ({
  width: `${width.value}px`,
  height: `${Math.max(1, stageHeight.value - (padded.value ? 32 : 0)) / scale.value}px`,
  transform: scale.value < 1 ? `scale(${scale.value})` : undefined,
}))
const screenLabel = (d: Device) => t(`entry.preview.${d}`)

function bundle() {
  const entries: Record<string, StoredEntry[]> = {}
  for (const e of props.entries ?? []) {
    const edited = props.editing && props.editing.brick === e.brick && props.editing.entry === e._id ? props.editing : undefined
    const data = edited ? { ...Object.fromEntries(Object.entries(e.data).filter(([k]) => !edited.fields.includes(k))), ...edited.data } : e.data
    ;(entries[e.brick] ??= []).push({ id: e._id, order: e.order, data: data as Record<string, Json>, prints: e.prints })
  }
  if (props.editing && !props.editing.entry) {
    ;(entries[props.editing.brick] ??= []).push({ id: 'new', order: Number.MAX_SAFE_INTEGER, data: props.editing.data as Record<string, Json> })
  }
  // Served like the platform's bundle endpoint: Markdown as trees, since the site has no parser, and entries by their
  // bundle id (D162); the entry not stored yet stays `new`.
  const storedIds = new Map((props.entries ?? []).map((e) => [e._id, e.bundleId]))
  return servedBundle({
    schema: props.schema, requestedLocale: props.locale, entries, files: props.files ?? (() => undefined), storedIds,
    schemaRev: props.site.schemaRev, contentRev: props.site.contentRev, generatedAt: new Date().toISOString(), today: todayIn(props.schema.timeZone),
  })
}

/**
 * The icons of the set a built bundle uses and their drawings from the platform: the bundle built here carries them like
 * the platform's own (`withIcons`), so the page draws an icon just picked, or a draft's, before it is online.
 */
const iconNames = ref<string[]>([])
const drawings = useIcons().drawings(() => iconNames.value)
function withDrawings(built: Bundle): Bundle {
  const used = new Set<string>()
  const out = withIcons(built, props.schema, (name) => { used.add(name); return drawings.value?.[name] })
  const names = [...used].sort()
  if (names.join() !== iconNames.value.join()) iconNames.value = names
  return out
}

let sends = 0
async function send() {
  if (!ready.value || (!props.online && !props.entries) || !frame.value?.contentWindow) return
  const run = ++sends
  const built = props.online ?? withDrawings(await bundle())
  const message: PreviewMessage = props.online
    ? { type: 'ginko:preview', session: session.value, site: props.site.slug, locale: props.locale, bundle: JSON.parse(JSON.stringify(built)), ...(props.follow && { follow: true as const }) }
    : { type: 'ginko:preview', session: session.value, site: props.site.slug, locale: props.locale, bundle: JSON.parse(JSON.stringify(built)), focus: focusNow() }
  // A newer edit was sent while this one was parsed.
  if (run === sends) frame.value?.contentWindow?.postMessage(message, origin.value)
}

/** `zoom`: the scale the page is drawn at, so its outline and label keep their size in the pane. */
const focusNow = () => ({ text: props.focus?.text ?? '', label: props.focus?.label ?? '', zoom: scale.value })
/**
 * Another field got the focus: the page outlines it at once. Typing changes the text, which travels with the next
 * bundle instead, so the page looks for it only once it shows it.
 */
function sendFocus() {
  if (!ready.value || !frame.value?.contentWindow) return
  frame.value.contentWindow.postMessage({ type: 'ginko:focus', session: session.value, site: props.site.slug, ...focusNow() } satisfies FocusMessage, origin.value)
}
watch(() => [props.focus?.path, scale.value], sendFocus)

function sendMarks() {
  if (!ready.value || !props.marks || !frame.value?.contentWindow) return
  const { on, bricks, selected } = props.marks
  const message: MarksMessage = { type: 'ginko:marks', session: session.value, site: props.site.slug, on, bricks: [...bricks], ...(selected && { selected }) }
  frame.value.contentWindow.postMessage(message, origin.value)
}
watch(() => props.marks, sendMarks, { deep: true })

let timer: ReturnType<typeof setTimeout> | undefined
function sendSoon() {
  clearTimeout(timer)
  timer = setTimeout(send, 250)
}
// The form's values change inside one object; the entries come as a new list with every update, so they need no deep watch.
watch(() => props.editing, sendSoon, { deep: true })
watch(() => [props.entries, props.locale, props.revision, props.online, drawings.value], sendSoon)
watch(() => props.locale, () => { session.value = crypto.randomUUID() })
watch(src, () => { ready.value = false; if (path.value) waitForReady(); else clearTimeout(readyTimer) })

function onMessage(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || event.origin !== origin.value) return
  const data = readPreviewMessage(event.data)
  if (data?.session !== session.value) return
  if (data.type === 'ginko:ready') {
    ready.value = true
    stuck.value = false
    clearTimeout(readyTimer)
    send()
    sendMarks()
    emit('ready', data.can ?? [])
  } else if (data.type === 'ginko:navigate') {
    emit('navigate', data.path)
    // A following frame belongs to a page that sets the new path and locale: those props load the frame once. Here the
    // frame would load first in the old language and then again.
    if (props.follow) return
    path.value = data.path
    session.value = crypto.randomUUID()
  } else if (data.type === 'ginko:mark') {
    emit('mark', data.id)
  } else if (data.type === 'ginko:at' && props.follow) {
    path.value = data.path
    emit('at', data.path, data.marks)
  }
}
onMounted(() => { window.addEventListener('message', onMessage); if (path.value) waitForReady() })
onBeforeUnmount(() => { window.removeEventListener('message', onMessage); clearTimeout(timer); clearTimeout(readyTimer) })
</script>

<template>
  <section :class="['@container grid h-full overflow-hidden bg-sidebar', $slots.bar ? 'grid-rows-[auto_auto_1fr]' : 'grid-rows-[auto_1fr]', docked ? 'border-l' : 'rounded-xl border']" :aria-label="t('entry.preview.label')">
    <header class="flex min-h-12 items-center gap-2 border-b bg-card px-3 py-1.5 text-sm">
      <div class="flex flex-none gap-0.5 rounded-[9px] bg-muted p-[3px]" role="group" :aria-label="t('entry.preview.device')">
        <button
          v-for="d in DEVICES" :key="d" type="button" :aria-pressed="device === d" :title="`${screenLabel(d)} · ${SCREENS[d].width} px`"
          class="inline-flex h-7 w-[34px] items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/80 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs dark:aria-pressed:bg-input/40 pointer-coarse:h-10 pointer-coarse:w-10"
          @click="pick(d)"
        >
          <component :is="SCREENS[d].icon" class="size-4" aria-hidden="true" />
          <span class="sr-only">{{ screenLabel(d) }}, {{ SCREENS[d].width }} px</span>
        </button>
      </div>
      <slot name="header" />
      <!-- The width the page is drawn at, and how much it is scaled down to fit. -->
      <span class="flex-none text-xs text-muted-foreground tabular-nums @max-[28rem]:hidden" aria-hidden="true">{{ width }} px<template v-if="scale < 1"> · {{ Math.round(scale * 100) }} %</template></span>
      <Button
        v-if="canScroll" type="button" variant="ghost" size="icon-sm" :aria-pressed="actual"
        :class="['text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground']"
        :aria-label="t('entry.preview.actualSize')" :title="t('entry.preview.actualSize')" @click="toggleActual"
      >
        <Maximize2Icon aria-hidden="true" />
      </Button>
      <span class="min-w-0 flex-1 truncate px-1 text-muted-foreground" :title="path">{{ path }}</span>
      <Button v-if="path" as-child variant="ghost" size="sm" class="text-muted-foreground">
        <a :href="siteHref" target="_blank" rel="noopener"><span class="@max-[40rem]:sr-only">{{ t('entry.preview.open') }}</span><SquareArrowOutUpRightIcon aria-hidden="true" /><span class="sr-only"> {{ t('nav.newTab') }}</span></a>
      </Button>
      <Button v-if="docked && !follow" type="button" variant="ghost" size="icon-sm" class="text-muted-foreground" :aria-label="t('entry.preview.close')" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </header>
    <!-- One quiet line under the header (the website view's hint). -->
    <div v-if="$slots.bar" class="border-b bg-card px-3 py-2 text-sm text-muted-foreground"><slot name="bar" /></div>
    <div v-if="!path" class="grid place-content-center p-6 text-center" role="status">
      <p class="max-w-[36ch] text-sm text-muted-foreground">{{ notice }}</p>
    </div>
    <div v-else ref="stage" :class="['relative min-h-0', scale === 1 && canScroll ? 'overflow-x-auto overflow-y-hidden' : 'overflow-hidden', padded && 'grid justify-items-center py-4']">
      <iframe
        ref="frame" :key="session" :src="src" :title="t('entry.preview.frameTitle')" :style="frameStyle"
        :class="['origin-top-left border-0 bg-white', padded && 'rounded-xl shadow-sm ring-1 ring-border']"
      />
      <div v-if="stuck" class="absolute inset-0 grid place-content-center justify-items-center gap-3 bg-card p-6 text-center" role="status">
        <p class="max-w-[36ch] text-sm text-muted-foreground">{{ t('entry.preview.stuck') }}</p>
        <Button as-child variant="secondary">
          <a :href="siteHref" target="_blank" rel="noopener">{{ t('entry.preview.openSite') }}</a>
        </Button>
      </div>
    </div>
  </section>
</template>
