<!-- The section of a Today card (UI.md 3): its state (status line, one line per change with an end that holds today
     with "Aufheben" or "Jetzt beenden" when the person may lift it, the week, the person's own proposals), its task
     row (the daily task first, the rare ones behind "⋯") and what it has on the website. Buttons come before the
     rows, so the frequent button keeps its place whatever the number of rows. Its drafts are under the drafts line of
     "Wartet auf dich" (slice 5). -->
<script setup lang="ts">
import { computed, inject, nextTick, ref } from 'vue'
import { CircleAlertIcon, CircleXIcon, ClockIcon, EllipsisIcon } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@studio/components/ui/dropdown-menu'
import { Skeleton } from '@studio/components/ui/skeleton'
import type { HeldView, Section, View } from '../../composables/useTodayAreas'
import type { Task } from '../../utils/content'
import { shownLabel } from '../../utils/labels'
import { GROW_DEFAULT, GROW_SM } from '../../utils/todayButton'
import TodayRows from './TodayRows.vue'
import { TODAY } from './context'

const props = defineProps<{
  sec: Section
  view: View
  /** The tinted hours card of an open day: the times stand large. */
  tinted?: boolean
  ownLine: (p: View['waiting'][number]) => string
  ownWhen: (at: number) => string
}>()
const { t, format } = useI18n()
const ctx = inject(TODAY)!

const label = (task: Task) => shownLabel(task.label, ctx.main)
const area = computed(() => shownLabel(props.sec.brick.label, ctx.main))
const main = computed(() => props.view.split.buttons[0])
/** A task of this card waits for entries that failed to load: it stays disabled, so the card says why. */
const failed = computed(() => ctx.contentFailed && [...props.view.split.buttons, ...props.view.split.more].some((task) => ctx.waits(props.sec.key, task)))
const reload = () => reloadNuxtApp({ force: true })
const others = computed(() => props.view.split.buttons.slice(1))
const hasState = computed(() => {
  const v = props.view
  return !!(v.status || v.statusPending || v.held.length || v.waiting.length || v.rejected.length)
})
/** The line whose lift asks its question first ("Jetzt beenden"). */
const asking = ref<string>()
// Ids of a held line's parts: the lift button and the confirm say which line and which question they belong to (Q-14).
const heldId = (h: HeldView, part: 'text' | 'lift' | 'ask' | 'confirm') => `held-${props.sec.key}-${h.id}-${part}`
const focus = (id: string) => nextTick(() => document.getElementById(id)?.focus())
/**
 * The press of a lift: one with a question asks first and the focus goes to the confirm; then the lift goes. After it
 * the focus goes to the card's heading (the line is gone), after a refusal back to the lift button (round Q-13).
 */
async function liftPressed(h: HeldView) {
  if (h.lift?.question && asking.value !== h.id) {
    asking.value = h.id
    return focus(heldId(h, 'confirm'))
  }
  const ok = await ctx.lift(h)
  asking.value = undefined
  return focus(ok ? `b-${props.sec.key}` : heldId(h, 'lift'))
}
function keep(h: HeldView) {
  asking.value = undefined
  return focus(heldId(h, 'lift'))
}

// A task started from "⋯": the menu must not take the focus back while the sheet opens; the sheet gives it to the
// trigger when it closes (the page's launcher).
const triggerId = computed(() => `more-${props.sec.key}`)
let fromMenu = false
function startFromMenu(task: Task) {
  fromMenu = true
  ctx.start(props.sec.key, task, document.getElementById(triggerId.value) ?? undefined)
}
function menuClosed(event: Event) {
  if (!fromMenu) return
  fromMenu = false
  event.preventDefault()
}
</script>

<template>
  <!-- A card's state stands close under its heading (the card's gap is for its parts). -->
  <div v-if="hasState" class="grid gap-1.5" :class="!(tinted && view.status?.open) && '-mt-2'">
    <template v-if="view.status">
      <p v-if="view.status.due" class="flex items-start gap-1.5 text-[13px] leading-[1.45] font-semibold text-warning" data-test="status">
        <CircleAlertIcon class="mt-px size-4 flex-none" aria-hidden="true" /><span>{{ view.status.text }}</span>
      </p>
      <!-- One sentence in two sizes; the space between the parts keeps it a sentence for a screen reader. -->
      <p v-else-if="tinted && view.status.open" class="grid gap-0.5" data-test="status">
        <span class="flex items-center gap-[7px] text-[13px] font-semibold text-accent-foreground"><span class="size-2 flex-none rounded-full bg-ring" aria-hidden="true" />{{ view.status.open.lead }}</span> <span class="font-display leading-[1.1] font-extrabold tracking-[-0.03em] text-balance tabular-nums" :class="view.status.open.count > 1 ? 'text-[28px]' : 'text-[40px]'">{{ view.status.open.times }}</span>
      </p>
      <p v-else class="text-[13px] leading-[1.45] text-muted-foreground" data-test="status">{{ view.status.text }}</p>
    </template>
    <Skeleton v-else-if="view.statusPending" class="h-5 w-48" />

    <div v-for="h in view.held" :key="h.id" class="grid gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm" data-test="dated-today">
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p :id="heldId(h, 'text')" class="min-w-0 font-semibold [overflow-wrap:anywhere]" data-test="dated-today-text">{{ h.text }}</p>
        <Button v-if="h.lift && asking !== h.id" :id="heldId(h, 'lift')" type="button" variant="outline" size="sm" :class="GROW_SM" class="max-sm:min-h-12" :aria-describedby="heldId(h, 'text')" :disabled="ctx.lifting" @click="liftPressed(h)">{{ h.lift.label }}</Button>
      </div>
      <template v-if="h.lift && asking === h.id">
        <p :id="heldId(h, 'ask')">{{ h.lift.question }}</p>
        <div class="flex flex-wrap gap-2">
          <Button :id="heldId(h, 'confirm')" type="button" variant="destructive" size="sm" :class="GROW_SM" class="max-sm:min-h-12" :aria-describedby="heldId(h, 'ask')" :disabled="ctx.lifting" @click="liftPressed(h)">{{ h.lift.label }}</Button>
          <Button type="button" variant="outline" size="sm" :class="GROW_SM" class="max-sm:min-h-12" @click="keep(h)">{{ t('site.common.cancel') }}</Button>
        </div>
      </template>
    </div>

    <p v-for="p in view.waiting" :key="p.proposal" class="flex gap-1.5 text-[13px] text-muted-foreground" data-test="own-waiting">
      <ClockIcon class="mt-0.5 size-3.5 flex-none" aria-hidden="true" /><span class="min-w-0 [overflow-wrap:anywhere]">{{ ownLine(p) }} · {{ t('site.quick.waiting', { when: ownWhen(p.createdAt) }) }}</span>
    </p>
    <p v-for="p in view.rejected" :key="p.proposal" class="flex gap-1.5 text-[13px] text-muted-foreground" data-test="own-rejected-note">
      <CircleXIcon class="mt-0.5 size-3.5 flex-none" aria-hidden="true" /><span class="min-w-0 [overflow-wrap:anywhere]">{{ t('today.rejectedNote', { line: ownLine(p) }) }}</span>
    </p>
  </div>

  <p v-if="failed" class="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" role="status" data-test="content-failed">
    <CircleAlertIcon class="size-4 flex-none" aria-hidden="true" />{{ t('basics.contentFailed') }}
    <Button type="button" variant="ghost" size="sm" class="max-[639px]:min-h-12" @click="reload">{{ t('basics.reloadPage') }}</Button>
  </p>

  <!-- Phone: the card's main task full width, the others in two columns; with two card columns they wrap in one row. -->
  <div v-if="main || view.split.more.length" class="grid gap-2 @[680px]:flex @[680px]:flex-wrap @[680px]:items-center">
    <!-- Outline like every card button: the page's one filled button is the first row of "Wartet auf dich" (slice 5). -->
    <Button v-if="main" type="button" variant="outline" class="w-full @[680px]:w-auto @max-[680px]:min-h-12" :class="GROW_DEFAULT" :disabled="ctx.waits(sec.key, main)" @click="ctx.start(sec.key, main)">{{ label(main) }}</Button>
    <div v-if="others.length || view.split.more.length" class="grid grid-cols-2 gap-2 @[680px]:contents [&>:last-child:nth-child(odd):not([aria-haspopup])]:col-span-2">
      <Button v-for="task in others" :key="task.id" type="button" variant="outline" :class="GROW_DEFAULT" class="@max-[680px]:min-h-12 @max-[680px]:w-full" :disabled="ctx.waits(sec.key, task)" @click="ctx.start(sec.key, task)">{{ label(task) }}</Button>
      <DropdownMenu v-if="view.split.more.length">
        <DropdownMenuTrigger as-child>
          <Button :id="triggerId" type="button" variant="outline" size="icon" class="@max-[680px]:h-auto @max-[680px]:min-h-12 @max-[680px]:w-full" :aria-label="t('today.moreTasks', { area })" :title="t('today.moreTasks', { area })">
            <EllipsisIcon class="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" @close-auto-focus="menuClosed">
          <DropdownMenuItem v-for="task in view.split.more" :key="task.id" class="min-h-9 pointer-coarse:min-h-12" :disabled="ctx.waits(sec.key, task)" @select="startFromMenu(task)">{{ label(task) }}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>

  <!-- Rows that failed to load are unknown: no list and no "nothing listed" (the page shows the load error). -->
  <TodayRows v-if="ctx.isTimed(sec.brick) && view.rows !== 'unknown'" :sec="sec" :listing="view.listing" :pending="view.rows === 'loading'" />
</template>
