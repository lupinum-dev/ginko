// The period of a period task's sheet (TaskSheet.vue, `repeats`): its line under the title, the lines of the states the
// paper names (copied from the earlier week, taken offline, removed, made by someone else meanwhile), and the turn of the
// period while the sheet is open, with "Für die neue Woche übernehmen" and "Neu eintragen".
import { entryPeriod, type Schema } from '@lupinum/ginko/internal'
import type { Brick } from '@lupinum/ginko'
import type { ComputedRef, Ref } from 'vue'
import type { Entry } from './useSiteData'
import type { useEntryForm } from './useEntryForm'
import type { Task } from '../utils/content'
import { periodDays, periodOfTask, repeatsOf } from '../utils/periods'
import { whoText } from '../utils/who'
import type { Words } from '../utils/when'

export interface TaskPeriodOptions {
  props: { brick: Brick; task: Task; entry?: Entry; schema: Schema; copyFrom?: Entry | null }
  isPeriod: ComputedRef<boolean>
  /** The period task is for the running period ("diese Woche"), not the next one. */
  thisPeriod: ComputedRef<boolean>
  /** The period the sheet works on: the one it opened with, until the person takes the input over to the new one. */
  sheetPeriod: Ref<{ start: string; end: string } | undefined>
  form: ReturnType<typeof useEntryForm>
  today: Ref<string>
  t: Words['t']
  uiLocale: Ref<string>
  dialog: () => HTMLDialogElement | null
}

export function useTaskPeriod(o: TaskPeriodOptions) {
  const { props, isPeriod, thisPeriod, sheetPeriod, form, today, t, uiLocale } = o
  /** The form starts from the newest earlier entry (`copyLast`); set by the sheet's start. */
  const copied = ref(false)
  /** The period's entry was online when the sheet opened: once it is a draft, someone took it offline meanwhile. */
  const wasOnline = ref(false)
  /** The period line under the title, by its days: "Woche vom 30. Nov. bis 6. Dez." */
  const periodLine = computed(() => (sheetPeriod.value ? t('period.week', { days: periodDays(sheetPeriod.value, uiLocale.value, today.value) }) : ''))
  /** The sheet no longer edits the entry it opened on: its input went to the new period, or to a new entry after "Neu eintragen". */
  const movedOn = ref(false)
  /** The line of a form that starts from the earlier week: "Übernommen von der Woche vom 23. bis 29. Nov. …". */
  const copiedLine = computed(() => {
    const repeats = repeatsOf(props.brick)
    // The site's week names the period, as in the list.
    const period = props.copyFrom && repeats ? entryPeriod(repeats, props.schema.week, props.copyFrom.data) : undefined
    if (!copied.value || !period) return ''
    return t(thisPeriod.value ? 'period.copiedThis' : 'period.copiedNext', { days: periodDays(period, uiLocale.value, today.value) })
  })
  /** State C/D, the offline column: the press saves and publishes again, and the button says so. */
  const wentOffline = computed(() => isPeriod.value && !movedOn.value && ((wasOnline.value && props.entry?.state === 'draft') || !!form.periodOffline.value))
  /** The period's entry is a draft that did not go offline while the sheet was open: the sheet says it is not online. */
  const showsDraftLine = computed(() => isPeriod.value && !movedOn.value && props.entry?.state === 'draft' && !wentOffline.value)
  /** State C/D, the trash column: who removed the entry, and "Neu eintragen" keeps the input for a new one. */
  const goneLine = computed(() => {
    const gone = form.periodGone.value
    if (!gone) return ''
    return t(thisPeriod.value ? 'period.removedThis' : 'period.removedNext', { name: gone.who ? whoText(gone.who, t) : t('who.member') })
  })
  /** Someone made this period's entry while the sheet showed none (state A): says who, above the conflict panel if any. */
  const takenLine = computed(() => {
    const c = form.conflict.value?.entry ? form.conflict.value : form.periodTaken.value
    if (!isPeriod.value || !c?.entry) return ''
    return t(thisPeriod.value ? 'period.takenThis' : 'period.takenNext', { name: c.who ? whoText(c.who, t) : t('who.member') })
  })
  // The period turns while the sheet is open (midnight, or the weekend rule): the input was for the week it opened with.
  // The press stays off until the person takes it over to the new week; the server refuses an old week anyway.
  const periodNow = computed(() => {
    const repeats = repeatsOf(props.brick)
    return isPeriod.value && repeats && props.task.kind === 'period' ? periodOfTask(props.schema, repeats, props.task, today.value) : undefined
  })
  /** The period the clock gave when the sheet opened or took its input over: a later one means the period turned. */
  const periodAtOpen = ref(periodNow.value?.start)
  const turned = computed(() => isPeriod.value && (form.periodTurned.value || (!!periodNow.value && periodNow.value.start !== periodAtOpen.value)))
  const turnedLine = computed(() => (turned.value && sheetPeriod.value ? t('period.turned', { days: periodDays(sheetPeriod.value, uiLocale.value, today.value) }) : ''))
  /** "Für die neue Woche übernehmen": the input stays, the period line and the press move to the period that runs now. */
  function takeOverPeriod() {
    // The server's word when it refused the press: this device's clock may be the one that is wrong.
    const now = form.turnedTo.value ?? periodNow.value
    if (!now) return
    sheetPeriod.value = { start: now.start, end: now.end }
    // What this device's clock says now, so its own later turn is still seen.
    periodAtOpen.value = periodNow.value?.start
    movedOn.value = true
    copied.value = false
    // The new period's entry (if any) is not known here: the press goes with nothing seen, and an entry made meanwhile
    // comes back as the conflict of state A, over which the input is kept.
    form.newEntry()
    document.getElementById('sheet-primary')?.focus()
  }
  /** "Neu eintragen" after the week's entry went to the trash: the press makes a new entry, and the focus goes to the first field. */
  function enterAgain() {
    form.newEntry()
    movedOn.value = true
    nextTick(() => o.dialog()?.querySelector<HTMLElement>('[data-test="sheet-fields"] :is(input, textarea, select, [contenteditable="true"]):not([type="hidden"]):not([disabled])')?.focus())
  }
  return { copied, wasOnline, periodLine, movedOn, copiedLine, wentOffline, showsDraftLine, goneLine, takenLine, turned, turnedLine, takeOverPeriod, enterAgain }
}
