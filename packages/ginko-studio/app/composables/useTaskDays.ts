// The days of a task sheet (TaskSheet.vue): "Gilt ab" of a task that asks the day (D131), "Gilt bis", "Jedes Jahr
// wiederholen" and a name of a task that asks both days (an exception), and the one press of a today-only task. Also the
// notices of the changes that wait or hold on the form's fields, "Bearbeiten" on one of them, and the save of a change
// with a day. The day inputs themselves are the sheet's (the form keeps them in its local copy with the input).
import { api } from '#convex/api'
import type { Brick, Locale } from '@lupinum/ginko'
import { NAME_MAX, nameProblem, readValue, stableJson, taskShape, todayIn, type ChangeName, type Schema } from '@lupinum/ginko/internal'
import type { ComputedRef, Ref } from 'vue'
import type { Entry } from './useSiteData'
import type { DatedExtra, useEntryForm } from './useEntryForm'
import { changesText, valuesText, type Data, type Task, type taskFields, type taskTouches } from '../utils/content'
import { messageOf } from '../utils/messageOf'
import { earliestStart, exceptionProblem } from '../utils/datedDays'
import { dayMonth as dayMonthIn, dayWords, shortDay as shortDayIn, yearlyDay as yearlyDayIn, type Words } from '../utils/when'
import { coveredHint as coveredText, datedLine, exceptionText, sameValues } from '../utils/datedLines'

/**
 * What a save does: `publish` goes online now (or waits for a yes), `draft` stays off the website (a new entry is a
 * draft, a change waits unpublished), `later` plans a new entry.
 */
export type Step = 'publish' | 'draft' | 'later'

export interface TaskDaysOptions {
  props: { site: string; brick: Brick; task: Task; entry?: Entry; main: Locale; schema: Schema; approval?: boolean }
  fields: ComputedRef<ReturnType<typeof taskFields>>
  /** The fields the task's dated notices are about: those it shows and those it sets. */
  touched: ComputedRef<ReturnType<typeof taskTouches>>
  isCreate: ComputedRef<boolean>
  removedHere: ComputedRef<boolean>
  publishStep: ComputedRef<boolean>
  foreign: ComputedRef<boolean>
  today: Ref<string>
  form: ReturnType<typeof useEntryForm>
  /** The sheet's day inputs, which its form keeps in the local copy. */
  inputs: { startsOn: Ref<string>; startsOnBad: Ref<boolean>; untilOn: Ref<string>; untilBad: Ref<boolean>; yearly: Ref<boolean>; changeName: Ref<string>; otherNames: Ref<Record<string, string>> }
  words: Words
  switchLanguage: (next: Locale) => Promise<void>
  beforeSend: () => void
  finish: (ok: boolean) => Promise<void>
}

export function useTaskDays(o: TaskDaysOptions) {
  const { props, fields, touched, form, today } = o
  const { startsOn, startsOnBad, untilOn, untilBad, yearly, changeName, otherNames } = o.inputs
  const { t, format } = o.words

  // "Gilt ab" (D131): a task that asks for the day, on an online entry. Empty is today: the save goes online as without
  // it. A day sends the changed fields as a change that starts on that day; the entry stays as it is until then. Only in
  // the main language's view: a change holds whole values, written in the main language (D119).
  /** What the task's declaration says (core taskShape); the sheet adds what holds only here: a create sheet or a removed entry asks no day. */
  const shape = computed(() => taskShape(props.task))
  const dayTask = computed(() => !o.isCreate.value && !o.removedHere.value)
  const taskAsksDay = computed(() => shape.value.time === 'days' && dayTask.value)
  const when = computed(() => (props.task.kind === 'edit' ? props.task.when : undefined))
  /**
   * The task asks both days (`when.until: 'ask'`): every save is an exception for those days, never a new normal
   * value. Its day fields stay also on an entry that went offline: the save is still an exception, which the server refuses.
   */
  const taskEnds = computed(() => taskAsksDay.value && shape.value.ends)
  /** What the task asks besides both days: "Jedes Jahr wiederholen" and a name. */
  const asksYearly = computed(() => taskEnds.value && shape.value.yearly)
  /** A today-only task (`when: { from: '@today', until: '@today' }`): one labelled press sends its fixed values for today. */
  const todayOnly = computed(() => shape.value.time === 'today' && dayTask.value)
  /** A today-only task may ask a name too: the reason of "Heute geschlossen". */
  const asksName = computed(() => (taskEnds.value || todayOnly.value) && shape.value.name)
  /** The switch is on, where the task asks for it: the days come back every year. */
  const isYearly = computed(() => asksYearly.value && yearly.value)
  // The field shows on an online entry, and stays while it holds a day (also half typed) when the entry goes offline
  // meanwhile: the day is still sent, and the server's refusal for a draft says why nothing was saved.
  const asksDay = computed(() => taskAsksDay.value && (taskEnds.value || o.publishStep.value || !!startsOn.value || startsOnBad.value))
  /** The day fields and the yearly switch: where the task asks a day, and not in another language's view. */
  const showsDays = computed(() => asksDay.value && !o.foreign.value)
  /** The name line. A name is asked only with both days or today only, so it shows without a check of the day field. */
  const showsNameLine = computed(() => asksName.value && !o.foreign.value)
  const startsOnError = ref('')
  watch([startsOn, yearly], () => { startsOnError.value = '' })
  const untilError = ref('')
  watch([startsOn, untilOn, yearly], () => { untilError.value = '' })
  const nameError = ref('')
  watch(changeName, () => { nameError.value = '' })
  /** The site's other languages, in the order of `locales`: one name line each under "Name". */
  const otherLocales = computed(() => props.schema.locales.slice(1))
  /**
   * The name lines of the other languages: on a site with more languages, while the main name holds text. Hidden, they
   * keep their text until the sheet closes (a retyped main name shows them again); a save without a main name sends none.
   */
  const showsOtherNames = computed(() => showsNameLine.value && otherLocales.value.length > 0 && changeName.value.trim() !== '')
  /** The refusal of a name in another language, at its line. */
  const otherNameError = ref<Record<string, string>>({})
  watch(otherNames, () => { otherNameError.value = {} }, { deep: true })
  // "Es ist noch nichts geändert" under the day field until the day or a value changes.
  const { unchangedDay } = form
  // By content: a save puts an equal copy into the draft, which is no change.
  watch(() => `${startsOn.value}\u0000${stableJson(form.draft.value)}`, () => { unchangedDay.value = false })
  const dayOn = computed(() => (taskAsksDay.value && startsOn.value ? startsOn.value : undefined))
  /** "Speichern" beside the publish press: not with a day, both days or a today-only press, which a draft would drop. */
  const showsDraftButton = computed(() => !dayOn.value && !taskEnds.value && !todayOnly.value)
  /**
   * A save with a day is on its way: the form goes back to the entry when it lands, so input typed meanwhile would
   * be lost. The fields and the day are inert until then. Set by that save itself, so nothing typed meanwhile ends it.
   */
  const datedSaving = ref(false)
  // The site's day decides whether a day names its year (F9), never the device's clock.
  const shortDay = (day: string) => shortDayIn(day, format, today.value)
  const dayMonth = (day: string) => dayMonthIn(day, format, today.value)
  const yearlyDay = (day: string) => yearlyDayIn(day, format)

  // Changes of the form's fields that wait for a later day (datedChanges.list): one notice each, so nobody plans over one
  // without knowing. "Bearbeiten" puts its day and values into the form; cancelling or moving one is done in Alles
  // bearbeiten.
  // A draft too: an entry taken offline keeps its changes, which then go into the draft on their day (D126).
  const datedArgs = () => (props.entry && !o.isCreate.value ? { site: props.site, entry: props.entry._id } : 'skip' as const)
  const { data: dated } = useConvexQuery(api.datedChanges.list, datedArgs, { server: false })
  const valueWords = computed(() => ({ t, format, currency: props.schema.currency }))
  /** A today-only task: the values it sets, as the notices write them ("Nur heute: Aus"). */
  const taskSet = computed(() => ((props.task.kind === 'edit' ? props.task.set : undefined) ?? {}) as Data)
  /**
   * A task that only fixes values ("Heute geschlossen", "Saisongericht"): its title says the values, so the sheet names
   * none ("Nur heute.", a change of the same values by name and days), and its name line is a short reason.
   */
  const onlyFixes = computed(() => shape.value.onlyFixes)
  const waitingNotices = computed(() => (dated.value ?? []).filter((c) => !c.stopped).flatMap((c) => {
    const ours = c.fields.filter((k) => Object.hasOwn(touched.value, k))
    if (!ours.length) return []
    const values = c.values as Data
    // A change that sets this task's own values is named by its name and days only.
    const changes = onlyFixes.value && sameValues(taskSet.value, values) ? null : changesText(touched.value, ours, values, props.main, valueWords.value)
    const holds = c.holds === true
    let text: string
    if (c.until === undefined) text = t(changes === null ? 'dated.days.waiting' : 'dated.waiting', { day: dayWords(c.from, format, today.value), changes: changes ?? '' })
    else {
      // What visitors see now, and the normal value it covers ("sonst 12,90 €") when that has a short form.
      const normal = holds && c.normal ? valuesText(touched.value, ours, c.normal as Data, props.main, valueWords.value) : undefined
      text = exceptionText({ ...c, until: c.until, holds }, changes, normal, valueWords.value)
    }
    return [{ id: c.id, from: c.from, until: c.until, holds, yearly: c.yearly === true, name: c.name, names: c.names, fields: ours, values, text }]
  }))
  type Notice = (typeof waitingNotices.value)[number]
  /** The line under a notice: two offers on the same days, a change that waits for an offer's end (datedLines). */
  const lineOf = (n: Notice) => datedLine(waitingNotices.value, n, valueWords.value)
  /** Under a field an exception covers today: what the website shows instead, and until when (spec rule 5). */
  const coveredHint = (key: string) => coveredText(waitingNotices.value, key, touched.value, props.main, valueWords.value)
  /**
   * "Bearbeiten" on a notice of the kind the task makes (an exception for a task that asks both days, else a change
   * without an end): its days and values go into the form. A holding exception keeps its start.
   * A season only through a task that asks `yearly`, as the server rules.
   */
  const mayEdit = (n: Notice) => asksDay.value && !o.foreign.value && (n.until !== undefined) === taskEnds.value && (!n.yearly || asksYearly.value)
  /** The waiting change "Bearbeiten" filled the form from: saved on its day, it is replaced (every field of it is sent). */
  const editing = ref<{ id: string; fields: string[] }>()
  function editChange(n: Notice) {
    if (!n.holds) startsOn.value = n.from
    if (n.until !== undefined) {
      untilOn.value = n.until
      yearly.value = n.yearly
      changeName.value = n.name ?? ''
      otherNames.value = Object.fromEntries(Object.entries(n.names ?? {}).filter(([locale]) => locale !== props.main))
    }
    // Only the fields the form shows take values; the ones the task sets it sends anyway.
    const shownKeys = n.fields.filter((key) => Object.hasOwn(fields.value, key))
    for (const key of shownKeys) form.setField(key, n.values[key] ?? undefined)
    editing.value = { id: n.id, fields: shownKeys }
    nextTick(() => document.getElementById(n.holds ? 'sheet-until' : 'sheet-starts-on')?.focus())
  }
  /**
   * The change being edited, by its row, while it still waits or holds: cancelled, gone online, ended or stopped
   * meanwhile, it counts no more, also when someone plans another change on the same day. Its days are the row's.
   */
  const edited = computed(() => {
    const row = editing.value && waitingNotices.value.find((n) => n.id === editing.value!.id)
    return row ? { id: row.id, from: row.from, until: row.until, holds: row.holds, yearly: row.yearly, fields: editing.value!.fields } : undefined
  })
  /** A holding exception being edited: "Gilt ab" is fixed and shown as text; the save edits that row (`change`). */
  const holdingEdit = computed(() => (edited.value?.holds ? edited.value : undefined))
  /** The first day of an exception save: "Gilt ab", empty is today; fixed for a holding exception being edited. */
  const exceptionFrom = computed(() => holdingEdit.value?.from ?? (startsOn.value || today.value))
  /**
   * Why the days of an exception cannot be sent yet (the press names it at its field): "Gilt ab" half typed or before
   * today; "Gilt bis" half typed, empty, before "Gilt ab", or before today (a holding exception, whose start passed).
   * With "Jedes Jahr wiederholen" "Gilt ab" may lie up to a year back and "Gilt bis" in the past (the change
   * then waits for next year), and the days must be shorter than a year. The server checks the same.
   */
  const daysProblem = computed(() => {
    if (!taskEnds.value) return undefined
    const holding = holdingEdit.value !== undefined
    const from = exceptionFrom.value
    if (!holding && startsOnBad.value) return 'startsBad' as const
    if (!holding && from < earliestStart(today.value, isYearly.value)) return isYearly.value ? 'startsTooFarBack' as const : 'startsPast' as const
    if (untilBad.value) return 'untilBad' as const
    if (!untilOn.value) return 'untilEmpty' as const
    return exceptionProblem({ from, until: untilOn.value, today: today.value, yearly: isYearly.value, holding })
  })
  /** The days an exception save sends; undefined while they are not both valid. */
  const exceptionDays = computed(() => {
    if (todayOnly.value) return { from: today.value, until: today.value }
    if (!taskEnds.value || daysProblem.value) return undefined
    return { from: exceptionFrom.value, until: untilOn.value }
  })
  /**
   * What the primary button says for an exception: "Für 26. Nov. bis 31. Dez. …", "Bis 31. Dez. …", "Für heute …", and
   * "Bis heute …" for one that started before today; "Jedes Jahr 1. Juni bis 31. Aug. …" for a yearly one (no year).
   */
  function exceptionLabel({ from, until }: { from: string; until: string }) {
    const verb = props.approval ? 'review' : 'publish'
    if (isYearly.value) return t(from === until ? `dated.${verb}YearlyOn` : `dated.${verb}Yearly`, { day: yearlyDay(from), until: yearlyDay(until) })
    if (until === today.value) return t(from < today.value ? `dated.${verb}UntilToday` : `dated.${verb}Today`)
    if (from <= today.value) return t(`dated.${verb}Until`, { until: dayMonth(until) })
    if (from === until) return t(`dated.${verb}On`, { day: dayMonth(from) })
    return t(`dated.${verb}FromUntil`, { day: dayMonth(from), until: dayMonth(until) })
  }
  /**
   * What the primary button says when the save has days, or undefined when it has none: a day sends a change of that day,
   * also when the entry went offline meanwhile (the server refuses it then and says why). A task with an end sends only
   * values for certain days, also while its days are not valid yet: it never names a change for good.
   */
  const daysLabel = computed(() => {
    if (exceptionDays.value) return exceptionLabel(exceptionDays.value)
    if (taskEnds.value) return t(props.approval ? 'dated.reviewDays' : 'dated.publishDays')
    if (dayOn.value) return t(props.approval ? 'dated.reviewFrom' : 'dated.publishFrom', { day: shortDay(dayOn.value) })
    return undefined
  })
  /**
   * After "Bearbeiten", another start plans a second change; the one being edited stays. An exception keeps being
   * the one edited while its start stays (an empty "Gilt ab" is today), whatever its end.
   */
  const secondChange = computed(() => {
    const was = edited.value
    if (!was || was.holds || startsOnBad.value) return ''
    const from = taskEnds.value ? exceptionFrom.value : startsOn.value
    return from && from !== was.from ? t('dated.secondChange', { day: dayWords(was.from, format, today.value) }) : ''
  })
  /** A press that changed nothing in a sheet without "Gilt ab" (today only, a holding exception): said by the button. */
  const unchangedHere = computed(() => unchangedDay.value && (todayOnly.value || !!holdingEdit.value))
  const todayValues = computed(() => {
    const set = taskSet.value
    return Object.keys(set).length ? changesText(props.brick.fields, Object.keys(set), set, props.main, valueWords.value) : ''
  })
  /**
   * A task with only fixed values on an entry that already reads them, defaults applied: its change shows
   * nothing new on the website, so the sheet says so before the press. The press stays allowed.
   */
  const alreadyHolds = computed(() => {
    const set = taskSet.value
    const entry = props.entry
    if (!entry || o.isCreate.value || !onlyFixes.value) return ''
    const holds = Object.keys(set).every((key) => stableJson(readValue(props.brick.fields, entry.data, key)) === stableJson(set[key]))
    return holds ? t('dated.alreadyHolds') : ''
  })

  /** A day field shows only in the main language's view: switch there before the focus. */
  async function focusDay(id: string) {
    await o.switchLanguage(props.main)
    return nextTick(() => document.getElementById(id)?.focus())
  }
  /**
   * The save of a change with a day (`from`), and for an exception its end (`extra`): the fields and days are inert while
   * it is on its way; a save that changed nothing for those days keeps the form open and says so under the day.
   * `same`: the fields of the change being edited, sent even when equal to the stored value, so it is replaced.
   */
  async function sendDated(from: string, same?: readonly string[], extra?: DatedExtra) {
    let ok: boolean
    o.beforeSend()
    datedSaving.value = true
    try {
      ok = await form.save(undefined, undefined, from, same, extra)
    } finally {
      datedSaving.value = false
    }
    if (!ok && unchangedDay.value) await focusDay(holdingEdit.value || todayOnly.value ? 'sheet-primary' : 'sheet-starts-on')
    await o.finish(ok)
  }
  /**
   * The name the save sends, or false after showing the platform's refusal of it (core `nameProblem`) with the focus on
   * its line. Every line trimmed, an empty one left out: a map of the main name and the other languages' names, which
   * replaces the stored name (the platform stores a map of the main name alone as one text); '' is no name.
   */
  function checkedName(): ChangeName | '' | false {
    const refusal = (problem: NonNullable<ReturnType<typeof nameProblem>>) => (problem === 'control' ? t('dated.nameControl') : t('dated.nameTooLong', { max: NAME_MAX }))
    const name = asksName.value ? changeName.value.trim() : ''
    const nameIs = name ? nameProblem(name) : undefined
    if (nameIs) {
      nameError.value = refusal(nameIs)
      void focusDay('sheet-name')
      return false
    }
    if (!name) return ''
    const others = otherLocales.value.flatMap((locale) => {
      const text = (otherNames.value[locale] ?? '').trim()
      return text ? [[locale, text] as const] : []
    })
    for (const [locale, text] of others) {
      const problem = nameProblem(text)
      if (!problem) continue
      otherNameError.value = { [locale]: refusal(problem) }
      void focusDay(`sheet-name-${locale}`)
      return false
    }
    return { [props.main]: name, ...Object.fromEntries(others) }
  }
  /** Shows why the days of an exception cannot be sent at their field, with the focus there; undefined when they can. */
  function refuseDays() {
    const problem = daysProblem.value
    if (problem === 'startsPast') startsOnError.value = messageOf({ key: 'errors.dayBeforeToday' })
    if (problem === 'startsTooFarBack') startsOnError.value = t('dated.startsTooFarBack')
    if (problem === 'startsBad' || problem === 'startsPast' || problem === 'startsTooFarBack') return focusDay('sheet-starts-on')
    if (!problem) return undefined
    if (problem !== 'untilBad') {
      untilError.value = problem === 'untilEmpty' ? t('dated.dayRequired') : problem === 'untilBeforeFrom' ? t('dated.untilBeforeFrom')
        : problem === 'yearlyTooLong' ? t('dated.yearlyTooLong') : problem === 'yearlyLeapDay' ? t('dated.yearlyLeapDay') : messageOf({ key: 'errors.dayBeforeToday' })
    }
    return focusDay('sheet-until')
  }
  /** An exception: "Gilt ab" empty is today, never before; "Gilt bis" is required, not before it nor today. */
  function sendException() {
    const refused = refuseDays()
    if (refused) return refused
    const name = checkedName()
    if (name === false) return
    const from = exceptionFrom.value
    // "Bearbeiten" edits that exception while its start stays: its values are all sent, so it is replaced.
    const was = edited.value?.until !== undefined && edited.value.from === from ? edited.value : undefined
    // A task whose fixed values (`set`) are the change has nothing to type: its days alone are a save, as for today only.
    const empty = Object.keys(taskSet.value).length > 0
    return sendDated(from, was?.fields, { until: untilOn.value, ...(was ? { change: was.id } : {}), ...(isYearly.value ? { yearly: true as const } : {}), ...(name ? { name } : {}), ...(empty ? { empty } : {}) })
  }
  /**
   * The save of a sheet with days: true or its promise when it took the press, undefined when the save has no day (the
   * sheet's own publish step sends it). Enter in a field and Ctrl+S never publish, and a change for other days is a
   * publish: the button does it.
   */
  function saveDays(step: Step): Promise<unknown> | true | undefined {
    // A day typed and not finished is not "today": nothing is saved until it is a day or the field is empty.
    if (asksDay.value && startsOnBad.value && !holdingEdit.value) return focusDay('sheet-starts-on')
    if ((taskEnds.value || todayOnly.value) && step === 'draft') {
      document.getElementById('sheet-primary')?.focus()
      return true
    }
    if (todayOnly.value) {
      const name = checkedName()
      if (name === false) return true
      return sendDated(today.value, undefined, { until: today.value, empty: true, ...(name ? { name } : {}) })
    }
    if (taskEnds.value) return sendException() ?? true
    const from = dayOn.value
    if (from === undefined) return undefined
    if (step === 'draft') {
      document.getElementById('sheet-primary')?.focus()
      return true
    }
    if (from <= todayIn(props.schema.timeZone)) {
      startsOnError.value = messageOf({ key: 'errors.dayNotAhead' })
      return focusDay('sheet-starts-on')
    }
    return sendDated(from, edited.value?.from === from ? edited.value.fields : undefined)
  }

  return {
    when, taskEnds, asksYearly, todayOnly, showsDays, showsNameLine, showsOtherNames, otherLocales, otherNameError, showsDraftButton, isYearly, startsOnError, untilError, nameError, datedSaving,
    shortDay, onlyFixes, waitingNotices, lineOf, coveredHint, mayEdit, editChange, edited, holdingEdit, exceptionFrom,
    daysLabel, secondChange, unchangedDay, unchangedHere, todayValues, alreadyHolds, saveDays,
  }
}
