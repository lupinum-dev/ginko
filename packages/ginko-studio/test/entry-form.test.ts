// @vitest-environment happy-dom
// The form engine of Schnell ändern and Alles bearbeiten (useEntryForm), mounted in a small component. The Nuxt
// auto-imports are Vue's own; only the Studio's writes (useOps), the toast and the signed-in person are replaced.
// Browser storage is happy-dom's real localStorage.
import { flushPromises, mount } from '@vue/test-utils'
import * as vue from 'vue'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Entry } from '../app/composables/useSiteData'
import type { EntryFormOptions } from '../app/composables/useEntryForm'

for (const name of ['ref', 'shallowRef', 'computed', 'reactive', 'watch', 'nextTick', 'provide', 'onMounted', 'onBeforeUnmount'] as const) vi.stubGlobal(name, vue[name])
vi.stubGlobal('onBeforeRouteLeave', () => {})
vi.stubGlobal('onBeforeRouteUpdate', () => {})
vi.stubGlobal('useConvexAuth', () => ({ user: vue.ref({ id: 'u1' }) }))
/** The Convex WebSocket, as useConvexConnectionState reports it. */
const connected = vue.ref(true)
vi.stubGlobal('useConvexConnectionState', () => ({ isConnected: connected }))
const toasts: string[] = []
vi.stubGlobal('useToast', () => ({ show: (text: string) => toasts.push(text) }))

const calls: unknown[] = []
const stored: Entry = {
  _id: 'e1', brick: 'dishes', kind: 'item', order: 1, rev: 5, lifeRev: 1, fieldRevs: { name: 2, description: 3 }, prints: {},
  data: { name: 'Wiener Schnitzel vom Kalb', description: 'Mit Petersilkartoffeln', sides: [{ _id: 'r1', name: 'Erdäpfelsalat' }] },
}
/** The next save is refused with this error (a conflict), as the server does. */
let refuseNext: unknown
/** The next save becomes a proposal, as for a task that needs approval. */
let proposeNext = false
/** The warnings the next save or create returns, as the server does for a draft without a time (D115). */
let warnNext: unknown[] | undefined
/** While set, the next save waits for it, as a save on its way does. */
let landing: Promise<void> | undefined
/** The live list's view of the entry: undefined once someone removed it. */
const live = vue.shallowRef<Entry | undefined>(stored)
/** The opId of every save sent, also of refused ones; opIds are made in order: op1, op2, … */
const sentOps: string[] = []
let made = 0
vi.stubGlobal('useOps', () => ({
  opId: () => `op${++made}`,
  saveEntry: async (args: { entry: string; baseRev: number; fields: unknown; op: string }) => {
    sentOps.push(args.op)
    await landing
    const refused = refuseNext
    refuseNext = undefined
    if (refused) throw refused
    calls.push(['save', { entry: args.entry, baseRev: args.baseRev, fields: args.fields }])
    // A save that needs approval writes nothing: no new revision.
    if (proposeNext) {
      proposeNext = false
      return {}
    }
    const warnings = warnNext ?? []
    warnNext = undefined
    return { rev: 7, warnings }
  },
  createEntry: async (args: { data: unknown }) => {
    calls.push(['create', args.data])
    const warnings = warnNext ?? []
    warnNext = undefined
    return { entry: 'e2', rev: 1, warnings }
  },
  savePeriod: async (args: { task: string; period: string; fields: unknown; seen: unknown; op: string }) => {
    sentOps.push(args.op)
    const refused = refuseNext
    refuseNext = undefined
    if (refused) throw refused
    calls.push(['period', { task: args.task, period: args.period, fields: args.fields, seen: args.seen }])
    if (proposeNext) {
      proposeNext = false
      return { proposal: 'p9' }
    }
    return { entry: 'w1', rev: 1 }
  },
  restoreEntry: async (entry: string, lifeRev: number) => {
    calls.push(['restore', entry, lifeRev])
    // Convex applies the restored entry to the live list before the mutation resolves.
    live.value = { ...stored, rev: 6, lifeRev: 3 }
    return true
  },
}))

const { useEntryForm } = await import('../app/composables/useEntryForm')
const { useKeptEntry } = await import('../app/composables/useKeptEntry')
const { default: ConflictPanel } = await import('../app/components/ConflictPanel.vue')

const brick = {
  kind: 'collection', label: 'Gerichte', listing: { title: 'name' },
  fields: {
    name: { type: 'text', label: 'Name', pos: 0 }, description: { type: 'longtext', label: 'Beschreibung', pos: 1 },
    sides: { type: 'list', label: 'Beilagen', pos: 2, of: { name: { type: 'text', label: 'Name' } } },
  },
} as never

/** The entry page: the entry from the live list, kept when it leaves it (as [entry].vue does). `options`: a quick-task sheet's. */
function mountForm(options: Partial<EntryFormOptions> = {}) {
  let form!: ReturnType<typeof useEntryForm>
  mount(vue.defineComponent({
    setup() {
      const { entry, removed } = useKeptEntry(() => 'e1', () => live.value)
      form = useEntryForm({
        site: vue.ref('restaurant'), brickKey: () => 'dishes', brick: () => brick, fields: () => (brick as { fields: never }).fields,
        entry: () => entry.value, removed: () => removed.value, main: () => 'de', locale: () => 'de', ...options,
      })
      form.load({ ...entry.value!.data })
      return () => vue.h('div')
    },
  }))
  return form
}

beforeEach(() => {
  calls.length = 0
  sentOps.length = 0
  made = 0
  toasts.length = 0
  live.value = stored
  refuseNext = undefined
  warnNext = undefined
  landing = undefined
  connected.value = true
  localStorage.clear()
})

describe('useEntryForm', () => {
  // Wrong behaviour caught: someone removes the entry while she types; the form loses her input, or Speichern
  // silently creates a new partial entry instead of saving onto the restored one.
  test('an entry removed meanwhile keeps the input, saves nothing, and "Wiederherstellen und speichern" saves it onto the entry', async () => {
    const form = mountForm()
    form.setField('description', 'Mit Erdäpfelsalat')
    live.value = undefined
    await vue.nextTick()

    expect(form.draft.value.description).toBe('Mit Erdäpfelsalat')
    expect(form.isCreate.value).toBe(false)
    expect(await form.save()).toBe(false)
    expect(calls).toEqual([])

    expect(await form.restoreAndSave(2)).toBe(true)
    expect(calls).toEqual([
      ['restore', 'e1', 2],
      ['save', { entry: 'e1', baseRev: 6, fields: { description: 'Mit Erdäpfelsalat' } }],
    ])
    expect(form.dirty.value).toBe(false)
  })

  // Wrong behaviour caught: a reload, crash or closed tab loses the typed input; or the copy comes back silently
  // and overwrites what someone saved meanwhile; or the copy does not name its area and title, so Heute cannot list it.
  test('after a reload the typed name is offered back; "Wiederherstellen" restores it and a name saved meanwhile is a conflict', async () => {
    const before = mountForm()
    before.setField('name', 'Schnitzel mit Preiselbeeren')
    await vue.nextTick()
    // The tab goes away: the copy is written at once, not after the pause.
    window.dispatchEvent(new Event('pagehide'))
    // Meanwhile the cook saves another name.
    live.value = { ...stored, rev: 6, fieldRevs: { ...stored.fieldRevs, name: 6 }, data: { ...stored.data, name: 'Kalbsschnitzel' } }

    const after = mountForm()
    expect(after.draft.value.name).toBe('Kalbsschnitzel')
    expect(after.localOffer.value).toMatchObject({ fields: { name: 'Schnitzel mit Preiselbeeren' }, brick: 'dishes', title: 'Schnitzel mit Preiselbeeren' })

    await after.restoreLocal()
    expect(after.draft.value.name).toBe('Schnitzel mit Preiselbeeren')
    expect(after.conflict.value).toEqual({ fields: ['name'], data: live.value.data, rev: 6 })
    expect(toasts).toEqual(['Wiederhergestellt. Inzwischen hat jemand Name geändert, bitte unten entscheiden.'])
  })
  // Wrong behaviour caught: while the offer stood open nothing typed was kept, so a second reload (or a crash) lost the
  // new text and offered the old copy again.
  test('text typed while a copy is offered is kept with it; "Nicht wiederherstellen" keeps only the new text', async () => {
    const reload = () => { window.dispatchEvent(new Event('pagehide')); return mountForm() }
    const first = mountForm()
    first.setField('name', 'Erster Versuch')
    await vue.nextTick()
    const second = reload()
    second.setField('description', 'Zweiter, viel längerer Text')
    await vue.nextTick()
    expect(second.localOffer.value?.fields).toEqual({ name: 'Erster Versuch' })

    const third = reload()
    expect(third.localOffer.value?.fields).toEqual({ name: 'Erster Versuch', description: 'Zweiter, viel längerer Text' })
    third.setField('description', 'Dritter Text')
    await vue.nextTick()
    third.dropLocal()
    expect(mountForm().localOffer.value?.fields).toEqual({ description: 'Dritter Text' })
  })
  // Wrong behaviour caught: two people each add a row to the same list at once; the conflict only offers to keep
  // one person's list, so the other row is lost.
  test('both add a row to the same list: "Beides behalten" saves both rows onto the new state', async () => {
    const form = mountForm()
    const salad = { _id: 'r1', name: 'Erdäpfelsalat' }
    form.setField('sides', [salad, { _id: 'r3', name: 'Kaspressknödel' }])
    refuseNext = {
      code: 'CHANGED_SINCE', message: 'Inzwischen hat jemand das geändert.',
      details: { rev: 6, conflicts: ['sides'], data: { ...stored.data, sides: [salad, { _id: 'r2', name: 'Frittatensuppe' }] }, by: { sides: { email: 'koch@example.com' } } },
    }
    expect(await form.save()).toBe(false)

    expect([form.mergeLists(), await form.saveAgain()]).toEqual([true, true])
    expect(calls).toEqual([
      ['save', { entry: 'e1', baseRev: 6, fields: { sides: [salad, { _id: 'r2', name: 'Frittatensuppe' }, { _id: 'r3', name: 'Kaspressknödel' }] } }],
    ])
  })
})

// A rows field keeps its rows, so a conflict merges row by row key, as a list merges by `_id`.
describe('notes of a draft (D116)', () => {
  const missing = { path: 'description', message: '„Beschreibung“ fehlt.', code: 'REQUIRED' }

  // Wrong behaviour caught: a draft saved with an empty required field shows it as an error (or not at all), a fixed
  // field keeps its note, a live entry's save shows notes about fields it did not touch, or a refused publish still
  // calls the field a note.
  test('a draft saved with an empty required field shows it as a note; typing there drops it; a refused publish shows it as an error', async () => {
    const form = mountForm({ draft: () => true })
    form.setField('description', undefined)
    warnNext = [missing]
    expect(await form.save()).toBe(true)
    expect([form.issues.value, form.fieldIssues.value]).toEqual([[], [{ ...missing, note: true }]])
    form.setField('description', 'Neu')
    expect(form.fieldIssues.value).toEqual([])
    form.showFieldErrors({ code: 'INVALID', message: 'Bitte prüfe die markierten Felder.', details: { errors: [missing] } })
    expect(form.fieldIssues.value).toEqual([missing])

    const liveForm = mountForm()
    liveForm.setField('name', 'Anders')
    warnNext = [missing]
    expect(await liveForm.save()).toBe(true)
    expect(liveForm.fieldIssues.value).toEqual([])
  })

  // Wrong behaviour caught: the first save of a new draft opens its own page, whose new form has lost the notes; or a
  // form opened after the entry was saved again (a sheet that never opened its page) shows the notes of its create.
  test('a new draft hands its notes once to the form of its own page, while its revision is unchanged; a publish at create has none', async () => {
    const createDraft = async () => {
      const create = mountForm({ entry: () => undefined })
      create.setField('name', 'Neu')
      warnNext = [missing]
      await create.save()
      expect(create.notes.value).toEqual([missing])
    }
    const page = (rev: number) => mountForm({ entry: () => ({ ...stored, _id: 'e2', rev }) })
    await createDraft()
    expect(page(1).notes.value).toEqual([missing])
    expect(page(1).notes.value).toEqual([])
    await createDraft()
    expect(page(2).notes.value).toEqual([])
    expect(page(1).notes.value).toEqual([])

    const published = mountForm({ entry: () => undefined })
    published.setField('name', 'Online')
    warnNext = [missing]
    await published.save(undefined, {})
    expect(published.notes.value).toEqual([])
  })
})

// Wrong behaviour caught: after "Meine Eingaben" the form still compared with the value from before the conflict, so a
// person who then typed that value again could not save it: the form showed 10, the website 12, and nothing was unsaved.
test('after "Meine Eingaben" the first value typed again is still input', () => {
  const form = mountForm()
  const first = form.draft.value.name
  form.setField('name', 'Meins')
  form.conflict.value = { fields: ['name'], data: { ...stored.data, name: 'Ihres' }, rev: 9 }
  expect(form.keepMine()).toBe(true)
  form.setField('name', first)
  expect([form.dirty.value, form.baseline.value.name]).toEqual([true, 'Ihres'])
})

describe('a rows field in a conflict', () => {
  const hoursBrick = {
    kind: 'collection', label: 'Gerichte', listing: { title: 'name' },
    fields: {
      name: { type: 'text', label: 'Name', pos: 0 },
      hours: { type: 'rows', label: 'Zeiten', pos: 1, rows: [{ key: 'mo', label: 'Montag' }, { key: 'tu', label: 'Dienstag' }], of: { note: { type: 'text', label: 'Notiz', translate: false } } },
    },
  } as never
  const rowsForm = () => mountForm({ brick: () => hoursBrick, fields: () => (hoursBrick as { fields: never }).fields })
  const withHours = (rev: number, mo: string, tu: string) => ({ ...stored, rev, data: { ...stored.data, hours: { mo: { note: mo }, tu: { note: tu } } } })
  /** I change Monday; the cook saved `theirs` meanwhile. */
  async function conflictOver(theirs: Entry) {
    live.value = withHours(5, 'zu', 'zu')
    const form = rowsForm()
    form.setField('hours', { mo: { note: '11–14' }, tu: { note: 'zu' } })
    refuseNext = { code: 'CHANGED_SINCE', message: 'Inzwischen hat jemand das geändert.', details: { rev: 6, conflicts: ['hours'], data: theirs.data, by: { hours: { email: 'koch@example.com' } } } }
    expect(await form.save()).toBe(false)
    return form
  }

  // Wrong behaviour caught: the weekday table offers no "Beides behalten" (it did when the rows were a list), so one
  // person's day is lost.
  test('we change different rows: "Beides behalten" saves both rows', async () => {
    const form = await conflictOver(withHours(6, 'zu', '17–22'))
    expect([form.mergeLists(), await form.saveAgain()]).toEqual([true, true])
    expect(calls).toEqual([['save', { entry: 'e1', baseRev: 6, fields: { hours: { mo: { note: '11–14' }, tu: { note: '17–22' } } } }]])
  })

  // Wrong behaviour caught: "Meine behalten" sends my whole table, so the cook's Tuesday goes back to what it was.
  test('"Meine behalten" keeps the row the other person changed and I left alone', async () => {
    const form = await conflictOver(withHours(6, 'zu', '17–22'))
    expect([form.keepMine(), await form.saveAgain()]).toEqual([true, true])
    expect(calls).toEqual([['save', { entry: 'e1', baseRev: 6, fields: { hours: { mo: { note: '11–14' }, tu: { note: '17–22' } } } }]])
  })

  // Wrong behaviour caught: a clash on one row is merged, and one person's value of that row is lost without a word.
  test('we change the same row differently: no "Beides behalten", the conflict stays', async () => {
    const form = await conflictOver(withHours(6, '12–15', 'zu'))
    expect(form.mergeLists()).toBe(false)
    expect(form.conflict.value?.fields).toEqual(['hours'])
    expect(calls).toEqual([])
  })
})

// A quick-task sheet edits every language of its texts and saves them whole (allLanguages).
describe('a form that saves every language', () => {
  const named = (rev: number, name: Record<string, string>) => ({ ...stored, rev, fieldRevs: { ...stored.fieldRevs, name: rev }, data: { ...stored.data, name } })
  const before = named(5, { de: 'Kalbsschnitzel', en: 'Veal schnitzel' })
  /** The cook's English, saved in Alles bearbeiten while the sheet was open. */
  const theirs = named(6, { de: 'Kalbsschnitzel', en: 'Viennese veal schnitzel' })

  // Wrong behaviour caught: "Meine behalten" sent the person's whole text, with the English as it was when the sheet
  // opened, so the English someone saved meanwhile was gone without a word; also when a copy restored after a reload
  // met that change.
  test.each(['in the open form', 'after a reload'])('"Meine behalten" keeps the English someone else saved meanwhile (%s)', async (when) => {
    live.value = before
    let form = mountForm({ allLanguages: true })
    form.setField('name', { de: 'Wiener Schnitzel', en: 'Veal schnitzel' })
    if (when === 'after a reload') {
      await vue.nextTick()
      window.dispatchEvent(new Event('pagehide'))
      live.value = theirs
      form = mountForm({ allLanguages: true })
      await form.restoreLocal()
    } else {
      refuseNext = { code: 'CHANGED_SINCE', message: 'Inzwischen hat jemand das geändert.', details: { rev: 6, conflicts: ['name'], data: theirs.data } }
      expect(await form.save()).toBe(false)
    }
    expect(form.conflict.value?.fields).toEqual(['name'])

    expect([form.keepMine(), await form.saveAgain()]).toEqual([true, true])
    expect(calls).toEqual([['save', { entry: 'e1', baseRev: 6, fields: { name: { de: 'Wiener Schnitzel', en: 'Viennese veal schnitzel' } } }]])
  })

  // Wrong behaviour caught: a copy from the sheet holds English typed there; Alles bearbeiten in German offered it and
  // saved only its German, and the English went for good with the copy.
  test.each([
    { typed: 'German only', name: { de: 'Wiener Schnitzel', en: 'Veal schnitzel' }, offered: true },
    { typed: 'English too', name: { de: 'Kalbsschnitzel', en: 'Viennese veal schnitzel' }, offered: false },
  ])('a copy from the sheet with $typed is offered in a German-only form: $offered', async ({ name, offered }) => {
    live.value = before
    mountForm({ allLanguages: true }).setField('name', name)
    await vue.nextTick()
    window.dispatchEvent(new Event('pagehide'))
    expect([!!mountForm().localOffer.value, !!mountForm({ allLanguages: true }).localOffer.value]).toEqual([offered, true])
  })
})

describe('the opId of a save', () => {
  // Wrong behaviour caught: "Speichern" again after a save whose answer was lost (a sign-out meanwhile) writes a
  // second time; or a changed input reuses the old opId, which the server refuses as OP_REUSED.
  test('a retried save with the same input reuses its opId; a changed input gets a new one', async () => {
    const signedOut = { code: 'IDENTITY_CHANGED', message: 'Du wurdest abgemeldet. Melde dich wieder an und versuche es noch einmal.' }
    const form = mountForm()
    form.setField('name', 'Kalbsschnitzel')
    refuseNext = signedOut
    expect(await form.save()).toBe(false)
    refuseNext = signedOut
    expect(await form.save()).toBe(false)
    form.setField('name', 'Schweinsschnitzel')
    expect(await form.save()).toBe(true)
    form.setField('description', 'Mit Reis')
    expect(await form.save()).toBe(true)
    expect(sentOps).toEqual(['op1', 'op1', 'op2', 'op3'])
  })
})

describe('saving while the connection is down', () => {
  // Wrong behaviour caught: a slow save on a working connection says "Wartet auf Verbindung …", or a save sent
  // while the connection is down says "Wird gespeichert …".
  test('the button waits for the connection only while a save is on its way and the connection is down', async () => {
    vi.useFakeTimers()
    try {
      let land!: () => void
      landing = new Promise((resolve) => { land = resolve })
      const form = mountForm()
      form.setField('name', 'Kalbsschnitzel')
      const saving = form.save()
      await vi.advanceTimersByTimeAsync(5000)
      expect([form.busy.value, form.offline.value]).toEqual([true, false])
      connected.value = false
      expect(form.offline.value).toBe(true)
      land()
      expect(await saving).toBe(true)
      expect(form.offline.value).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  // Wrong behaviour caught: with the network gone, the button said "Wird gespeichert …" for up to a minute, because
  // the Convex socket notices a lost network only when it closes or after its 60 s check.
  test('the browser going offline during a save waits at once, also while the Convex socket still looks open', async () => {
    let land!: () => void
    landing = new Promise((resolve) => { land = resolve })
    const form = mountForm()
    form.setField('name', 'Kalbsschnitzel')
    const saving = form.save()
    // The save first hands over held input (flush), so it is on its way a few microtasks later.
    await vi.waitUntil(() => form.busy.value)
    window.dispatchEvent(new Event('offline'))
    expect([connected.value, form.busy.value, form.offline.value]).toEqual([true, true, true])
    window.dispatchEvent(new Event('online'))
    expect(form.offline.value).toBe(false)
    land()
    expect(await saving).toBe(true)
  })
})

describe('ConflictPanel', () => {
  // Wrong behaviour caught: the server says who saved the name meanwhile, but the panel says "jemand", so she
  // cannot ask that person before choosing a version.
  test('one person changed every conflicting field: the heading names them', () => {
    const data = { ...stored.data, name: 'Schnitzel vom Schwein' }
    const panel = mount(ConflictPanel, {
      props: {
        conflict: { fields: ['name'], data, by: { name: { email: 'koch@example.com' } } },
        draft: { ...stored.data, name: 'Schnitzel mit Preiselbeeren' }, baseline: stored.data,
        fields: (brick as { fields: never }).fields, locale: 'de', main: 'de', canKeepBoth: false,
      },
    })
    expect(panel.find('strong').text()).toBe('koch@example.com hat inzwischen Name geändert.')
  })

  // Wrong behaviour caught: "Speichern" pressed at the bottom of a long form on a phone opened the panel far above, out
  // of sight; the person saw only "Nicht gespeichert".
  test('the panel comes into view and takes the focus when it opens', () => {
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView')
    const panel = mount(ConflictPanel, {
      props: { conflict: { fields: ['name'], data: stored.data }, draft: stored.data, baseline: stored.data, fields: (brick as { fields: never }).fields, locale: 'de', main: 'de', canKeepBoth: false },
      attachTo: document.body,
    })
    expect([document.activeElement, shown.mock.contexts[0]]).toEqual([panel.element, panel.element])
    panel.unmount()
    shown.mockRestore()
  })

  // Wrong behaviour caught (R10): her own save from a second tab read "anna@lupinum.test hat inzwischen Beschreibung
  // geändert.", as if someone else had changed it; a colleague with a name was named by address.
  test.each([
    [{ self: true } as const, 'Du hast Name inzwischen in einem anderen Fenster geändert.'],
    [{ kind: 'member', name: 'Jonas' } as const, 'Jonas hat inzwischen Name geändert.'],
  ])('the heading for a save by %o', (who, heading) => {
    const panel = mount(ConflictPanel, {
      props: {
        conflict: { fields: ['name'], data: { ...stored.data, name: 'Schnitzel vom Schwein' }, by: { name: who } },
        draft: { ...stored.data, name: 'Schnitzel mit Preiselbeeren' }, baseline: stored.data,
        fields: (brick as { fields: never }).fields, locale: 'de', main: 'de', canKeepBoth: false,
      },
    })
    expect(panel.find('strong').text()).toBe(heading)
  })
})

describe('TaskSheet', () => {
  /** The sheet's live reads by function name: a test changes one to play the server's next answer. */
  const answered = new Map<string, vue.Ref<unknown>>()
  /**
   * A sheet of the restaurant: `task` of `brickKey`, on `data` as the stored entry (none for a create task); the
   * server's prefill is `prefill`, and other queries answer from `answers` by function name.
   */
  async function sheetOf(o: { brickKey: string; task: string; data?: Record<string, unknown>; prefill: Record<string, unknown>; answers?: Record<string, unknown>; reopen?: string; props?: Record<string, unknown>; entry?: Partial<Entry> }) {
    const { serializeSchema } = await import('@lupinum/ginko/internal')
    const { default: restaurant } = await import('../../../sites/restaurant/ginko.config.ts')
    const { useI18n } = await import('#imports')
    const { useEntryForm } = await import('../app/composables/useEntryForm')
    const { default: TaskSheet } = await import('../app/components/TaskSheet.vue')
    vi.stubGlobal('useI18n', useI18n)
    vi.stubGlobal('useEntryForm', useEntryForm)
    // No own proposal unless the test gives one.
    const answers: Record<string, unknown> = { 'proposals.ownFor': null, ...o.answers }
    answered.clear()
    vi.stubGlobal('useConvexQuery', (fn: unknown) => {
      const data = vue.ref(String(fn) === 'tasks.prefill' ? o.prefill : answers[String(fn)])
      answered.set(String(fn), data)
      return { data, error: vue.ref(undefined) }
    })
    vi.stubGlobal('useConvexMutation', () => ({ pending: vue.ref(false), mutate: async () => ({}) }))
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
    const schema = serializeSchema(restaurant)
    const brick = schema.bricks[o.brickKey]!
    const entry = o.data ? { ...stored, _id: 'l1', brick: o.brickKey, kind: brick.kind === 'single' ? 'single' : 'item', data: o.data, ...o.entry } as Entry : undefined
    const sheet = mount(TaskSheet, {
      props: { site: 'restaurant', brickKey: o.brickKey, brick, task: brick.tasks!.find((t) => t.id === o.task)!, entry, main: 'de', locales: ['de', 'en'], schema, reopen: o.reopen, ...o.props },
      // The site's week, as layouts/site.vue provides it: rows of workdays follow it.
      global: { provide: { 'ginko:week': vue.ref(schema.week) } },
      attachTo: document.body,
    })
    await flushPromises()
    return sheet
  }
  /** A dish of the restaurant as stored, and "Gericht bearbeiten" on it; the server's prefill gives the stored values. */
  const dish = { category: 'mains', name: { de: 'Wiener Schnitzel' }, description: { de: 'Mit Petersilkartoffeln' }, price: { amount: 2500 }, allergens: [], veg: 'none', onMenu: true }
  const dishSheet = (answers: Record<string, unknown> = {}, reopen?: string) => sheetOf({ brickKey: 'menu', task: 'edit', data: dish, prefill: dish, answers, reopen })
  /** The cook's own proposal for the dish (proposals.ownFor), sent on Monday 12.10.2026 at 10:00 in Vienna. */
  const ownProposal = (over: Record<string, unknown> = {}) => ({
    proposal: 'p1', status: 'open', task: 'menu.edit', fields: { name: { de: 'Wiener Schnitzel mit Salat' } },
    createdAt: Date.UTC(2026, 9, 12, 8), decidedAt: null, decidedBy: null, reason: null, fits: true, ...over,
  })
  const nameOf = (sheet: Awaited<ReturnType<typeof sheetOf>>) => (sheet.get('#f-name').element as HTMLInputElement).value

  // Wrong behaviour caught: after sending, the cook's sheet opened on the stored values again, so he thought nothing was
  // saved and typed everything a second time.
  test('with an open own proposal the sheet starts from it and says it waits for approval', async () => {
    const sheet = await dishSheet({ 'proposals.ownFor': ownProposal() })
    expect(nameOf(sheet)).toBe('Wiener Schnitzel mit Salat')
    expect(sheet.get('[data-test="own-proposal"]').text()).toBe('Wartet auf ein Ja, gesendet 12.10.2026, 10:00. Wenn du speicherst, ersetzt das deine Anfrage.Anfrage zurücknehmen')
    sheet.unmount()
  })

  // Wrong behaviour caught: after "Zurückziehen" the sheet kept the withdrawn values with nothing saying they were not on
  // their way, closing did not ask, and Speichern sent the withdrawn proposal again.
  test('once the own proposal is withdrawn, the untouched sheet shows the stored values again', async () => {
    const sheet = await dishSheet({ 'proposals.ownFor': ownProposal() })
    expect(nameOf(sheet)).toBe('Wiener Schnitzel mit Salat')
    answered.get('proposals.ownFor')!.value = null
    await flushPromises()
    expect(nameOf(sheet)).toBe('Wiener Schnitzel')
    expect(sheet.find('[data-test="own-proposal"]').exists()).toBe(false)
    sheet.unmount()

    // The same for a proposal the sheet has just sent.
    const sent = await dishSheet()
    await sent.get('#f-name').setValue('Wiener Schnitzel mit Salat')
    // A renamed dish may need other allergens.
    await sent.get('.check button').trigger('click')
    proposeNext = true
    await sent.get('form').trigger('submit')
    await flushPromises()
    answered.get('proposals.ownFor')!.value = ownProposal()
    await flushPromises()
    answered.get('proposals.ownFor')!.value = null
    await flushPromises()
    expect(nameOf(sent)).toBe('Wiener Schnitzel')
    sent.unmount()
  })

  // Wrong behaviour caught: with the input set back to the website's values, the banner still promised that Speichern
  // replaces the proposal, but Speichern had nothing to send and the proposal stayed.
  test('input set back to the stored values points to Anfrage zurücknehmen', async () => {
    const sheet = await dishSheet({ 'proposals.ownFor': ownProposal() })
    await sheet.get('#f-name').setValue('Wiener Schnitzel')
    expect(sheet.get('[data-test="own-proposal"]').text()).toBe('Wartet auf ein Ja, gesendet 12.10.2026, 10:00. Deine Eingaben sind wieder wie auf der Website: Um die Anfrage zu verwerfen, nimm sie zurück.Anfrage zurücknehmen')
    sheet.unmount()
  })

  // Wrong behaviour caught: the sheet started from a waiting proposal whose name the owner had changed since, so Speichern
  // proposed the cook's old name again over the owner's newer one.
  test('an open own proposal that no longer fits: the sheet starts from the stored values and says why', async () => {
    const sheet = await dishSheet({ 'proposals.ownFor': ownProposal({ fits: false }) })
    expect(nameOf(sheet)).toBe('Wiener Schnitzel')
    expect(sheet.get('[data-test="own-proposal"]').text()).toBe('Deine Anfrage (gesendet 12.10.2026, 10:00) passt nicht mehr: Inzwischen hat jemand das geändert. Hier siehst du den aktuellen Stand.Anfrage zurücknehmen')
    sheet.unmount()
  })

  // Wrong behaviour caught: a rejection was a dead end: the cook had to type everything again to fix one word.
  test('a rejected own proposal shows the reason and reopens with its values, at once when the sheet is opened for it', async () => {
    const rejected = ownProposal({ status: 'rejected', decidedAt: Date.UTC(2026, 9, 12, 9), decidedBy: { kind: 'member' }, reason: 'Bitte mit Preis.' })
    const sheet = await dishSheet({ 'proposals.ownFor': rejected })
    expect(nameOf(sheet)).toBe('Wiener Schnitzel')
    expect(sheet.get('[data-test="own-proposal"]').text()).toContain('Ein Mitglied hat Nein gesagt: „Bitte mit Preis.“')
    await sheet.findAll('button').find((b) => b.text() === 'Deine Anfrage wieder öffnen')!.trigger('click')
    expect(nameOf(sheet)).toBe('Wiener Schnitzel mit Salat')
    sheet.unmount()

    const opened = await dishSheet({ 'proposals.ownFor': rejected }, 'p1')
    expect(nameOf(opened)).toBe('Wiener Schnitzel mit Salat')
    opened.unmount()
  })

  // Wrong behaviour caught: "Deinen Vorschlag wieder öffnen" replaced what the person had typed without asking, and
  // closing the sheet then no longer asked either.
  test('the reopen button is offered only while nothing is typed', async () => {
    const offered = (sheet: Awaited<ReturnType<typeof sheetOf>>, label: string) => sheet.findAll('button').some((b) => b.text() === label)
    const rejected = ownProposal({ status: 'rejected', decidedAt: Date.UTC(2026, 9, 12, 9), decidedBy: { kind: 'member' }, reason: 'Bitte mit Preis.' })
    const sheet = await dishSheet({ 'proposals.ownFor': rejected })
    expect(offered(sheet, 'Deine Anfrage wieder öffnen')).toBe(true)
    await sheet.get('#f-name').setValue('Schnitzel')
    expect(offered(sheet, 'Deine Anfrage wieder öffnen')).toBe(false)
    sheet.unmount()
  })

  describe('a period task (repeats)', () => {
    /** The week of 30 Nov to 6 Dec 2026 and the one before it, as the page reads them when the sheet opens. */
    const week = { start: '2026-11-30', end: '2026-12-06' }
    const lastWeek = { ...stored, _id: 'w0', brick: 'lunch', data: { weekOf: '2026-11-23', note: { de: 'Suppe inklusive' } } } as Entry
    const periodSheet = (o: { task?: string; data?: Record<string, unknown>; entry?: Partial<Entry>; copyFrom?: Entry | null; approval?: boolean; answers?: Record<string, unknown>; period?: { start: string; end: string } } = {}) => sheetOf({
      brickKey: 'lunch', task: o.task ?? 'thisWeek', data: o.data, entry: o.entry, prefill: {}, answers: o.answers,
      props: { period: o.period ?? week, copyFrom: o.copyFrom === undefined ? lastWeek : o.copyFrom, approval: o.approval },
    })
    const noteOf = (sheet: Awaited<ReturnType<typeof sheetOf>>) => (sheet.get('#f-note').element as HTMLInputElement).value
    const press = async (sheet: Awaited<ReturnType<typeof sheetOf>>) => { await sheet.get('#sheet-primary').trigger('click'); await flushPromises() }

    // State A. Wrong behaviour caught: the copied week counts as typed input (closing asks, a local copy is written), or
    // the line names the week by ISO days, or the press makes the entry without the copied values.
    test('a missing week starts from last week, says so, closes without asking, and one press sends it', async () => {
      const sheet = await periodSheet()
      expect([noteOf(sheet), sheet.get('[data-test="period-line"]').text(), sheet.get('[data-test="period-copied"]').text(), sheet.get('#sheet-primary').text()]).toEqual([
        'Suppe inklusive', 'Woche vom 30. Nov.\u2009–\u20096. Dez.', 'Aus der Woche vom 23.–29. Nov. übernommen. Ändere, was diese Woche anders ist.', 'Für diese Woche veröffentlichen',
      ])
      expect(sheet.find('#f-weekOf').exists()).toBe(false)
      await sheet.get('button[aria-label="Schließen"]').trigger('click')
      expect([sheet.emitted('close')?.length, localStorage.length]).toEqual([1, 0])
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: expect.objectContaining({ note: { de: 'Suppe inklusive' } }), seen: null }]])
      sheet.unmount()
    })

    // P-12. Wrong behaviour caught: the copied week is named by its stored day plus six days, so an entry whose day is
    // not a Monday is called a week that never was ("25. Nov.–1. Dez."); the site's week rule names it.
    test('the copied week is named by the site\'s week, not by its stored day plus six days', async () => {
      const sheet = await periodSheet({ copyFrom: { ...lastWeek, data: { ...lastWeek.data, weekOf: '2026-11-25' } } as Entry })
      expect(sheet.get('[data-test="period-copied"]').text()).toBe('Aus der Woche vom 23.–29. Nov. übernommen. Ändere, was diese Woche anders ist.')
      sheet.unmount()
    })

    // State B. Wrong behaviour caught: a week without an earlier one (or copyLast off) shows another week's values.
    test('a missing week without an earlier one starts empty', async () => {
      const sheet = await periodSheet({ copyFrom: null })
      expect([noteOf(sheet), sheet.find('[data-test="period-copied"]').exists()]).toEqual(['', false])
      sheet.unmount()
    })

    // P-1. Wrong behaviour caught: with no entry (last week's copy) or a draft, Enter in a field or Ctrl+S put the week
    // online, so a half-checked copy went to the website. Only the button that names the week writes.
    test.each([
      ['A, no entry: the copy of last week', {}],
      ['C, a draft', { data: lastWeek.data, entry: { state: 'draft' as const } }],
    ])('state %s: Enter and Ctrl+S write nothing; the button does', async (_, o) => {
      const sheet = await periodSheet(o)
      await sheet.get('#f-note').setValue('Ohne Suppe')
      await sheet.get('#f-note').trigger('keydown', { key: 'Enter' })
      await sheet.get('form').trigger('submit')
      await sheet.get('form').trigger('keydown', { key: 's', ctrlKey: true })
      await flushPromises()
      expect(calls).toEqual([])
      await press(sheet)
      expect(calls).toHaveLength(1)
      sheet.unmount()
    })

    // State E. Wrong behaviour caught: the cook's sheet opens on last week's copy instead of his waiting request, so a
    // second press replaces his request with values he did not mean; or the line does not say that it waits.
    test('a waiting own request for the week is where the sheet starts; the next press replaces it', async () => {
      const own = { ...ownProposal(), task: 'lunch.thisWeek', fields: { note: { de: 'Mit Salat' } } }
      const sheet = await periodSheet({ approval: true, answers: { 'proposals.ownFor': own } })
      expect([noteOf(sheet), sheet.find('[data-test="period-copied"]').exists(), sheet.get('[data-test="own-proposal"]').text(), sheet.get('#sheet-primary').text()]).toEqual([
        'Mit Salat', false, 'Wartet auf ein Ja, gesendet 12.10.2026, 10:00. Wenn du wieder sendest, ersetzt das deine Anfrage.Anfrage zurücknehmen', 'Für diese Woche zur Prüfung senden',
      ])
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: expect.objectContaining({ note: { de: 'Mit Salat' } }), seen: null }]])
      sheet.unmount()
    })

    // Row "the period turns while the sheet is open". Wrong behaviour caught: a press after the week turned sends last
    // week's input as if it were for the new week, or taking it over loses the input or still names the old week.
    test('the week turns while the sheet is open: the press is off until the input is taken over to the new week', async () => {
      vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))
      try {
        const sheet = await periodSheet({ copyFrom: null })
        await sheet.get('#f-note').setValue('Mit Salat')
        vi.setSystemTime(new Date('2026-12-09T10:00:00Z'))
        document.dispatchEvent(new Event('visibilitychange'))
        await flushPromises()
        expect([sheet.get('[data-test="period-turned"]').text(), sheet.get('#sheet-primary').attributes('aria-disabled')]).toEqual([
          'Die Woche hat gewechselt. Diese Eingaben waren für die Woche vom 30. Nov.\u2009–\u20096. Dez. gedacht.Für die neue Woche übernehmen', 'true',
        ])
        // P-10: the inactive press says why (a screen reader hears the turned line with it).
        const why = sheet.get('#sheet-primary').attributes('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent)
        expect(why).toContain('Die Woche hat gewechselt. Diese Eingaben waren für die Woche vom 30. Nov.\u2009–\u20096. Dez. gedacht.')
        await press(sheet)
        expect(calls).toEqual([])
        await sheet.findAll('button').find((b) => b.text() === 'Für die neue Woche übernehmen')!.trigger('click')
        expect([sheet.get('[data-test="period-line"]').text(), noteOf(sheet), sheet.find('[data-test="period-turned"]').exists(), sheet.get('#sheet-primary').attributes('aria-disabled')]).toEqual([
          'Woche vom 7.–13. Dez.', 'Mit Salat', false, undefined,
        ])
        await press(sheet)
        expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-12-07', fields: expect.objectContaining({ note: { de: 'Mit Salat' } }), seen: null }]])
        sheet.unmount()
      } finally {
        vi.useRealTimers()
      }
    })

    // The same row when the clock of this device did not see it: the server refuses the old week (P1). Wrong behaviour
    // caught: the refusal, which carries last week's entry, opens the conflict panel as if someone had changed it; or
    // (P-7) taking the input over reads the new week from this device's clock, which did not turn.
    test('the server says the week turned: the sheet says so, with no conflict panel, and takes the input to the server\'s week', async () => {
      const sheet = await periodSheet({ data: lastWeek.data, entry: { state: 'live' } })
      refuseNext = { code: 'CHANGED_SINCE', key: 'errors.periodTurned', message: 'Die Woche hat gewechselt.', details: { entry: 'l1', rev: 5, lifeRev: 1, data: lastWeek.data, period: { start: '2026-12-07', end: '2026-12-13' } } }
      await sheet.get('#f-note').setValue('Ohne Suppe')
      await press(sheet)
      expect([sheet.find('[data-test="period-turned"]').exists(), sheet.findAll('button').some((b) => b.text() === 'Meine Eingaben behalten')]).toEqual([true, false])
      await sheet.findAll('button').find((b) => b.text() === 'Für die neue Woche übernehmen')!.trigger('click')
      await press(sheet)
      expect([sheet.get('[data-test="period-line"]').text(), calls]).toEqual(['Woche vom 7.–13. Dez.', [['period', { task: 'lunch.thisWeek', period: '2026-12-07', fields: expect.objectContaining({ note: { de: 'Ohne Suppe' } }), seen: null }]]])
      sheet.unmount()
    })

    // Rows "half-typed input, then close" and "a local copy is restored". Wrong behaviour caught: last week's unsaved
    // input is offered in this week's sheet, where restoring it would send it as this week's menu.
    test('the local copy is kept per week: offered again for its own week only', async () => {
      const typed = await periodSheet({ copyFrom: null })
      await typed.get('#f-note').setValue('Mit Salat')
      window.dispatchEvent(new Event('pagehide'))
      typed.unmount()
      const nextWeek = await periodSheet({ copyFrom: null, period: { start: '2026-12-07', end: '2026-12-13' } })
      const offered = nextWeek.find('[data-test="local-draft"]').exists() || nextWeek.text().includes('Wiederherstellen')
      nextWeek.unmount()
      const sameWeek = await periodSheet({ copyFrom: null })
      expect([offered, sameWeek.text().includes('Wiederherstellen')]).toEqual([false, true])
      sameWeek.unmount()
    })

    // States C and D. Wrong behaviour caught: a press on a draft without a change does nothing (it stays off the
    // website), or a press on an online entry sends fields nobody changed, or Enter in a field puts the week online.
    test('a draft is published by the press; an online entry sends only what changed, and Enter publishes nothing', async () => {
      const draft = await periodSheet({ data: lastWeek.data, entry: { state: 'draft' } })
      expect(draft.get('[data-test="period-draft"]').text()).toBe('Entwurf, noch nicht auf der Website')
      await press(draft)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: {}, seen: { entry: 'l1', rev: 5, lifeRev: 1 } }]])
      draft.unmount()
      calls.length = 0
      const online = await periodSheet({ data: lastWeek.data, entry: { state: 'live' } })
      await online.get('#f-note').setValue('Ohne Suppe')
      await online.get('#f-note').trigger('keydown', { key: 'Enter' })
      await online.get('form').trigger('submit')
      await flushPromises()
      expect(calls).toEqual([])
      await press(online)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: { note: { de: 'Ohne Suppe' } }, seen: { entry: 'l1', rev: 5, lifeRev: 1 } }]])
      online.unmount()
    })

    // Column "someone else made the entry meanwhile" of A. Wrong behaviour caught: the second person's input is lost, or
    // the next press makes a second entry instead of saving over the one that is there now.
    test('someone entered the week meanwhile: the sheet says who, keeps the input, and the next press saves over that entry', async () => {
      const sheet = await periodSheet({ copyFrom: null })
      await sheet.get('#f-note').setValue('Mit Salat')
      refuseNext = { code: 'CHANGED_SINCE', message: 'Für die Woche … gibt es schon einen Eintrag.', details: { entry: 'x9', rev: 3, lifeRev: 2, data: { weekOf: '2026-11-30', note: { de: 'Mit Suppe' } }, who: { email: 'anna@example.com' } } }
      await press(sheet)
      expect([sheet.get('[data-test="period-taken"]').text(), noteOf(sheet), sheet.emitted('entry')]).toEqual(['anna@example.com hat diese Woche gerade eingetragen.', 'Mit Salat', [['x9']]])
      const keep = sheet.findAll('button').find((b) => b.text() === 'Meine Eingaben behalten')!
      await keep.trigger('click')
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: expect.objectContaining({ note: { de: 'Mit Salat' } }), seen: { entry: 'x9', rev: 3, lifeRev: 2 } }]])
      sheet.unmount()
    })

    // Check 2 of round P: the colleague's entry has every value the sheet would send. Wrong behaviour caught: an empty
    // conflict panel (a heading with no lines) asks for an answer about nothing.
    test('someone entered the week with the same values: the sheet says who and takes their entry, with no conflict panel', async () => {
      const sheet = await periodSheet({ copyFrom: null })
      await sheet.get('#f-note').setValue('Mit Suppe')
      refuseNext = { code: 'CHANGED_SINCE', message: 'Für die Woche … gibt es schon einen Eintrag.', details: { entry: 'x9', rev: 3, lifeRev: 2, data: { weekOf: '2026-11-30', note: { de: 'Mit Suppe' } }, who: { email: 'anna@example.com' } } }
      await press(sheet)
      expect([sheet.get('[data-test="period-taken"]').text(), sheet.findAll('button').some((b) => b.text() === 'Meine Eingaben behalten'), noteOf(sheet), sheet.emitted('entry')]).toEqual([
        'anna@example.com hat diese Woche gerade eingetragen.', false, 'Mit Suppe', [['x9']],
      ])
      sheet.unmount()
    })

    // P-2. Wrong behaviour caught: every value copied from last week counted as typed, so "Meine Eingaben behalten"
    // put last week's dishes and note over the colleague's new entry (and the copied dishes asked "Noch richtig?"
    // before the first press). Only the one typed day may change.
    test('copied values are not input: "Meine Eingaben behalten" over a colleague\'s entry changes only the typed day', async () => {
      const dish = (de: string) => ({ dish: { de }, price: { amount: 1200 }, allergens: [] })
      const week = (...d: string[]) => Object.fromEntries(['mo', 'tu', 'we', 'th', 'fr'].map((k, i) => [k, dish(d[i]!)]))
      const copy = { ...lastWeek, data: { weekOf: '2026-11-23', note: { de: 'Suppe inklusive' }, days: week('Kürbissuppe', 'Tafelspitz', 'Linsen', 'Fisch', 'Strudel') } } as Entry
      const sheet = await periodSheet({ copyFrom: copy })
      const tuesday = sheet.findAll('li').find((li) => li.find('h3').exists() && li.find('h3').text() === 'Dienstag')!
      await tuesday.find('input').setValue('Kaspressknödel')
      await tuesday.findAll('button').find((b) => b.text() === 'Ja, stimmt')!.trigger('click')
      const theirs = { weekOf: '2026-11-30', note: { de: 'Mit Salat' }, days: week('Gulasch', 'Knödel', 'Risotto', 'Forelle', 'Palatschinken') }
      refuseNext = { code: 'CHANGED_SINCE', message: 'Für die Woche … gibt es schon einen Eintrag.', details: { entry: 'x9', rev: 3, lifeRev: 2, data: theirs } }
      await press(sheet)
      await sheet.findAll('button').find((b) => b.text() === 'Meine Eingaben behalten')!.trigger('click')
      calls.length = 0
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', seen: { entry: 'x9', rev: 3, lifeRev: 2 }, fields: { days: week('Gulasch', 'Kaspressknödel', 'Risotto', 'Forelle', 'Palatschinken') } }]])
      sheet.unmount()
    })

    // State C/D, the offline column. Wrong behaviour caught: the sheet still says the week is online, or the press saves
    // without putting it back online.
    test('the week went offline meanwhile: the sheet says so and the press publishes it again', async () => {
      const sheet = await periodSheet({ data: lastWeek.data, entry: { state: 'live' } })
      await sheet.setProps({ entry: { ...(sheet.props('entry') as Entry), state: 'draft', lifeRev: 2 } })
      expect([sheet.get('[data-test="period-offline"]').text(), sheet.get('#sheet-primary').text(), sheet.find('[data-test="period-draft"]').exists()]).toEqual([
        'Diese Woche ist inzwischen offline.', 'Für diese Woche wieder veröffentlichen', false,
      ])
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: {}, seen: { entry: 'l1', rev: 5, lifeRev: 2 } }]])
      sheet.unmount()
    })

    // The same column when the press arrives before the page saw the unpublish (P-4, check 2). Wrong behaviour caught:
    // the refusal opens an empty conflict panel, or the next press sends the old life state again and is refused again.
    test('a press refused because the week went offline: the sheet shows it offline with who, and the next press publishes it again', async () => {
      const sheet = await periodSheet({ data: lastWeek.data, entry: { state: 'live' } })
      await sheet.get('#f-note').setValue('Ohne Suppe')
      refuseNext = { code: 'CHANGED_SINCE', key: 'errors.periodOffline', message: 'anna@example.com hat diese Woche offline genommen.', details: { entry: 'l1', rev: 5, lifeRev: 2, data: lastWeek.data, who: { email: 'anna@example.com' } } }
      await press(sheet)
      expect([sheet.get('[data-test="period-offline"]').text(), sheet.get('#sheet-primary').text(), sheet.findAll('button').some((b) => b.text() === 'Meine Eingaben behalten'), noteOf(sheet), calls]).toEqual([
        'anna@example.com hat diese Woche offline genommen.', 'Für diese Woche wieder veröffentlichen', false, 'Ohne Suppe', [],
      ])
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: { note: { de: 'Ohne Suppe' } }, seen: { entry: 'l1', rev: 5, lifeRev: 2 } }]])
      sheet.unmount()
    })

    // P-10. Wrong behaviour caught: after "Neu eintragen" on a draft that went to the trash, the sheet still says it
    // edits a draft, and the focus stays on the button that is gone, so a keyboard user lands at the top of the page.
    test('"Neu eintragen" on a removed draft: the draft line goes, and the focus is in the first field', async () => {
      const sheet = await periodSheet({ data: lastWeek.data, entry: { state: 'draft' } })
      refuseNext = { code: 'CHANGED_SINCE', message: 'Der Eintrag dieser Woche wurde inzwischen entfernt.', details: { entry: 'l1', rev: 5, deleted: true, data: lastWeek.data } }
      await press(sheet)
      await sheet.findAll('button').find((b) => b.text() === 'Neu eintragen')!.trigger('click')
      await flushPromises()
      const focused = document.activeElement
      expect([sheet.find('[data-test="period-draft"]').exists(), sheet.get('[data-test="sheet-fields"]').element.contains(focused), focused?.tagName]).toEqual([false, true, 'INPUT'])
      sheet.unmount()
    })

    // State C/D, the trash column. Wrong behaviour caught: the press brings back the removed entry, the input is lost, or
    // "Neu eintragen" sends the old entry again instead of making a new one.
    test('the week went to the trash meanwhile: the sheet says who, and "Neu eintragen" makes a new entry with the input', async () => {
      const sheet = await periodSheet({ data: lastWeek.data, entry: { state: 'live' } })
      await sheet.get('#f-note').setValue('Mit Salat')
      refuseNext = { code: 'CHANGED_SINCE', message: 'Der Eintrag dieser Woche wurde inzwischen entfernt.', details: { entry: 'l1', rev: 5, deleted: true, data: lastWeek.data, who: { email: 'anna@example.com' } } }
      await press(sheet)
      expect([sheet.get('[data-test="period-gone"] p').text(), noteOf(sheet), calls]).toEqual(['anna@example.com hat den Eintrag dieser Woche entfernt.', 'Mit Salat', []])
      await sheet.findAll('button').find((b) => b.text() === 'Neu eintragen')!.trigger('click')
      await press(sheet)
      expect(calls).toEqual([['period', { task: 'lunch.thisWeek', period: '2026-11-30', fields: expect.objectContaining({ note: { de: 'Mit Salat' } }), seen: null }]])
      sheet.unmount()
    })

    // Wrong behaviour caught: a button that does not say which week it puts online, or that promises the website to a
    // person whose press only sends a request.
    test.each([
      ['thisWeek', false, 'Für diese Woche veröffentlichen'],
      ['nextWeek', false, 'Für nächste Woche veröffentlichen'],
      ['thisWeek', true, 'Für diese Woche zur Prüfung senden'],
      ['nextWeek', true, 'Für nächste Woche zur Prüfung senden'],
    ])('the button of %s (approval %s) says "%s"', async (task, approval, label) => {
      const sheet = await periodSheet({ task, approval, copyFrom: null })
      expect(sheet.get('#sheet-primary').text()).toBe(label)
      sheet.unmount()
    })
  })
})
