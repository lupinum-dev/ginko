// Approval is on (SPEC 17): the server answers a write with a proposal and writes nothing. Every Studio
// write path must then say "Sent for approval", offer no Undo, and not read fields a proposal does not have.
// Only the Convex mutations and the toast are replaced; messages come from the real catalogs.
import { ConvexError } from 'convex/values'
import { ConvexCallError, normalizeConvexError } from '@lupinum/better-convex-nuxt/errors'
import { describe, expect, test, vi } from 'vitest'
import { todayIn } from '@lupinum/ginko/internal'

const mocks = vi.hoisted(() => ({ results: new Map<string, unknown>(), toasts: [] as { text: string; action?: unknown }[], actionError: undefined as unknown }))
vi.mock('#imports', async () => {
  const { createFormatters, createTranslator } = await import('@lupinum/ginko-i18n/core')
  const { compileCatalogs } = await import('@lupinum/ginko-i18n/compile')
  // The server's error texts join under `server`, as modules/server-messages.ts does.
  const catalogs = compileCatalogs({
    de: { ...(await import('../i18n/de.json')).default, server: (await import('../../ginko-server/i18n/de.json')).default },
    en: { ...(await import('../i18n/en.json')).default, server: (await import('../../ginko-server/i18n/en.json')).default },
  })
  const { ref } = await import('vue')
  return {
    useI18n: () => ({ t: createTranslator({ messages: catalogs.en, fallback: catalogs.de, language: 'en', timeZone: 'Europe/Vienna' }).t, format: createFormatters('en-GB', { timeZone: 'Europe/Vienna' }), locale: { value: 'en' } }),
    useConvexAction: () => ({ pending: ref(false), run: async () => { throw mocks.actionError } }),
  }
})
vi.mock('../app/composables/useToast', () => ({ useToast: () => ({ show: (text: string, opts?: { action?: unknown }) => mocks.toasts.push({ text, action: opts?.action }) }) }))

import { isSignInRequired, opErrorOf, provideLastingOps, useOps } from '../app/composables/useOps'
import { useUpdateSite } from '../app/composables/useUpdateSite'

const holder: { lasting?: unknown } = {}
vi.stubGlobal('useToast', () => ({ show: (text: string, opts?: { action?: unknown }) => mocks.toasts.push({ text, action: opts?.action }) }))
vi.stubGlobal('useConvexMutation', (name: string) => ({ mutate: async () => mocks.results.get(String(name)) }))
vi.stubGlobal('provide', (_key: unknown, value: unknown) => { holder.lasting = value })
vi.stubGlobal('inject', () => holder.lasting)
provideLastingOps()

const ops = useOps({ value: 'demo' } as never)
const proposal = { proposal: 'p1', status: 'open' }
const sent = 'Sent. It waits for a yes from the owner.'

// [path, mutation it calls, a normal result, the call, toasts of a normal result]
const paths: [string, string, unknown, () => Promise<unknown>, number][] = [
  ['saveEntry', 'entries.save', { entry: 'e', rev: 2, change: 'c1' }, () => ops.saveEntry({ entry: 'e', baseRev: 1, fields: {}, op: 'o', main: 'de' }), 1],
  ['createEntry', 'entries.create', { entry: 'e', state: 'live' }, () => ops.createEntry({ brick: 'b', data: {}, op: 'o', main: 'de' }), 1],
  ['removeEntry', 'entries.remove', { entry: 'e', lifeRev: 2 }, () => ops.removeEntry('e', 1), 1],
  ['restoreEntry', 'entries.restore', { entry: 'e', lifeRev: 3, state: 'online' }, () => ops.restoreEntry('e', 2), 1],
  ['publishEntry', 'entries.publish', { entry: 'e', lifeRev: 2 }, () => ops.publishEntry('e', 1, { timeZone: 'Europe/Vienna', main: 'de' }), 1],
  ['unpublishEntry', 'entries.unpublish', { entry: 'e', lifeRev: 2, contentRev: 4 }, () => ops.unpublishEntry('e', 1, { timeZone: 'Europe/Vienna', wasLive: true, main: 'de' }), 1],
  ['undoChange', 'entries.undo', { change: 'c2' }, () => ops.undoChange('c1'), 1],
  ['revertEntry', 'entries.revert', { entry: 'e', change: 'c3' }, () => ops.revertEntry('e', 'c1'), 1],
]

// Slice 4, A5. Wrong behaviour caught: the person changed a planned draft, its plan now waits for a yes, and the message
// still says only "Draft saved", so they think it goes online at its time.
test('a saved draft whose plan waits for a yes again says so, with the plan\'s time', async () => {
  mocks.toasts.length = 0
  mocks.results.set('entries.save', { entry: 'e', rev: 3, change: 'c1', planWaits: Date.UTC(2026, 11, 6, 10) })
  await ops.saveEntry({ entry: 'e', baseRev: 2, fields: { price: { amount: 950 } }, op: 'o', main: 'de', draft: true, timeZone: 'Europe/Vienna' })
  expect(mocks.toasts.map((m) => m.text)).toEqual(['Saved. Because you changed the draft, the plan for 6 Dec, 11:00 waits for a yes again.'])
})

// Wrong behaviour caught (E5): a change for a later day sent for review said only "Sent for approval", so the person
// could not tell that it is planned for a day and not meant to go online at once.
test('a change for a later day sent for review names its day', async () => {
  mocks.toasts.length = 0
  mocks.results.set('entries.save', proposal)
  await ops.saveEntry({ entry: 'e', baseRev: 1, fields: { price: { amount: 2290 } }, op: 'o', main: 'de', from: '2026-12-05' })
  expect(mocks.toasts.map((m) => m.text)).toEqual(['Sent for review. Planned from Saturday 5 December.'])
})

// Wrong behaviour caught (E6): a save with a day said "Saved. Online from …" when the server wrote nothing, or when the
// save emptied that day's change, so the person believed a change was planned.
test.each([
  ['a change waits for that day', { entry: 'e', rev: 2, change: 'c1', dated: 'd1', from: '2026-12-05' }, ['Saved. On the website from Saturday 5 December.'], undefined],
  ['the save emptied that day', { entry: 'e', rev: 2, change: 'c1', dated: null, from: '2026-12-05' }, ['Taken back.'], undefined],
  ['nothing was written', { entry: 'e', rev: 2, contentRev: 3, warnings: [] }, [], true],
] as const)('a save with a day: %s', async (_case, answer, toasts, unchanged) => {
  mocks.toasts.length = 0
  mocks.results.set('entries.save', answer)
  const result = await ops.saveEntry({ entry: 'e', baseRev: 1, fields: { price: { amount: 2290 } }, op: 'o', main: 'de', from: '2026-12-05' })
  expect([mocks.toasts.map((m) => m.text), 'unchanged' in result ? result.unchanged : undefined]).toEqual([toasts, unchanged])
})

// Round L13. Wrong behaviour caught: a change for one day said "from Saturday 5 December to Saturday 5 December", and
// one for today did not say it is on the website today.
test.each([
  ['saved, today', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, 'today', 'Saved. On the website today.'],
  ['saved, another day', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, '2026-12-05', 'Saved. On the website on Saturday 5 December.'],
  ['sent for review, today', proposal, 'today', 'Sent for review. Planned for today.'],
  ['sent for review, another day', proposal, '2026-12-05', 'Sent for review. Planned for Saturday 5 December.'],
] as const)('a change for one day: %s', async (_case, answer, day, toast) => {
  mocks.toasts.length = 0
  mocks.results.set('entries.save', answer)
  const from = day === 'today' ? todayIn('Europe/Vienna') : day
  await ops.saveEntry({ entry: 'e', baseRev: 1, fields: { price: { amount: 990 } }, op: 'o', main: 'de', from, until: from, timeZone: 'Europe/Vienna' })
  expect(mocks.toasts.map((m) => m.text)).toEqual([toast])
})

// Slice 4, rows "save, yearly on" (days ahead, today inside, both days in the past), on 8 October 2027. Wrong behaviour
// caught: a season's toast names a year or reads like a one-off change; one whose days have passed this year does not say
// from when (or names this year's day); one that holds now does not say so.
test.each([
  // Round N8: the next time starts in another calendar year than today, so `first` carries its year.
  ['days ahead', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, ['2028-06-01', '2028-08-31'], 'Saved. On the website every year from 1 Jun to 31 Aug, starting Thursday, 1 June 2028.'],
  ['both days in the past', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, ['2027-06-01', '2027-08-31'], 'Saved. On the website every year from 1 Jun to 31 Aug, starting Thursday, 1 June 2028.'],
  ['one day, later this year', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, ['2027-12-24', '2027-12-24'], 'Saved. On the website every year on 24 Dec, starting Friday 24 December.'],
  ['today inside the days', { entry: 'e', rev: 2, change: 'c1', dated: 'd1' }, ['2026-10-01', '2026-10-31'], 'Saved. On the website every year from 1 Oct to 31 Oct, starting today.'],
  ['sent for review', proposal, ['2028-06-01', '2028-08-31'], 'Sent for review. Planned every year from 1 Jun to 31 Aug.'],
] as const)('a change that comes back every year: %s', async (_case, answer, [from, until], toast) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.parse('2027-10-08T10:00:00Z'))
  try {
    mocks.toasts.length = 0
    mocks.results.set('entries.save', answer)
    await ops.saveEntry({ entry: 'e', baseRev: 1, fields: { price: { amount: 990 } }, op: 'o', main: 'de', from, until, yearly: true, timeZone: 'Europe/Vienna' })
    expect(mocks.toasts.map((m) => m.text)).toEqual([toast])
  } finally {
    vi.useRealTimers()
  }
})

describe('writes that become proposals', () => {
  test.each(paths)('%s: request says "Sent. It waits for a yes", no Undo, no throw', async (_name, mutation, _normal, run) => {
    mocks.toasts.length = 0
    mocks.results.set(mutation, proposal)
    await expect(run()).resolves.not.toThrow()
    expect(mocks.toasts).toEqual([{ text: sent, action: undefined }])
  })

  test.each(paths)('%s: a normal result keeps its own toast', async (_name, mutation, normal, run, count) => {
    mocks.toasts.length = 0
    mocks.results.set(mutation, normal)
    await run()
    expect(mocks.toasts).toHaveLength(count)
    expect(mocks.toasts.map((t) => t.text)).not.toContain(sent)
  })
})

// Wrong behaviour caught: next to "Now in the trash", the save hint "On the website in about a minute." read as if
// the removed entry came back; and a draft, never on the website, was said to leave it (also on the undo of a create).
test.each([
  ['a live entry', () => ops.removeEntry('e', 1), 'Now in the trash. Off the website in about a minute.'],
  ['a draft', () => ops.removeEntry('e', 1, undefined, undefined, true), 'Now in the trash.'],
  ['a new draft, through Undo', async () => {
    mocks.results.set('entries.create', { entry: 'e', state: 'draft' })
    await ops.createEntry({ brick: 'b', data: {}, op: 'o' })
    await (mocks.toasts.pop()!.action as { run: () => Promise<void> }).run()
  }, 'Now in the trash.'],
])('removing %s says where it went', async (_name, run, text) => {
  mocks.toasts.length = 0
  mocks.results.set('entries.remove', { entry: 'e', lifeRev: 2 })
  await run()
  expect(mocks.toasts.map((toast) => toast.text)).toEqual([text])
})

describe('when it shows on the website', () => {
  // Wrong behaviour caught: a price planned for November was saved with "On the website in about a minute", so the owner
  // took it for live now; an approval of one said the same.
  test.each([
    // D131: a change for a later day says its day and offers no Rückgängig (it is cancelled in the editor's notice).
    ['a save for a later day', 'entries.save', { entry: 'e', rev: 2, change: 'c1', dated: 'd1', from: '2026-10-17' }, () => ops.saveEntry({ entry: 'e', baseRev: 1, fields: {}, op: 'o', from: '2026-10-17' }), 'Saved. On the website from Saturday 17 October.'],
    ['changes published for a later day', 'entries.publish', { entry: 'e', state: 'live', from: '2026-10-17' }, () => ops.publishChanges('e', 1, 2, { from: '2026-10-17', main: 'de' }), 'Changes from Saturday 17 October.'],
    ['a save that shows now', 'entries.save', { entry: 'e', rev: 2, change: 'c1' }, () => ops.saveEntry({ entry: 'e', baseRev: 1, fields: {}, op: 'o' }), 'Saved. On the website in about a minute. If it still shows the old version, reload it once.'],
  ])('%s', async (_name, mutation, result, run, text) => {
    mocks.toasts.length = 0
    mocks.results.set(mutation, result)
    await run()
    expect(mocks.toasts.map((t) => t.text)).toEqual([text])
    if (_name.includes('later day')) expect(mocks.toasts[0]!.action).toBeUndefined()
  })
})

describe('failed calls', () => {
  const errors = [{ path: 'name', message: 'Bitte ausfüllen.', code: 'required' }]
  // Wrong behaviour caught: a call that a closed sheet cancelled, or a sign-out in another tab, shows "That did not
  // work" and logs an error; or a server refusal loses its code, text or field errors on the way to the form.
  test.each([
    ['server INVALID', normalizeConvexError(new ConvexError({ code: 'INVALID', key: 'errors.pleaseCheckMarkedFields', message: 'Bitte prüfe die markierten Felder.', details: { errors } }), { functionName: 'entries:save' }),
      { code: 'INVALID', message: 'Please check the marked fields.', key: 'errors.pleaseCheckMarkedFields', details: { errors } }],
    ['CANCELLED', new ConvexCallError({ kind: 'unknown', code: 'CANCELLED', message: 'Convex mutation cancelled: its owning scope was disposed.', functionName: 'entries:save', outcome: 'not-sent' }),
      { code: 'CANCELLED', message: '' }],
    ['IDENTITY_CHANGED', new ConvexCallError({ kind: 'authentication', code: 'IDENTITY_CHANGED', message: 'The signed-in user changed.', functionName: 'entries:save', outcome: 'unknown' }),
      { code: 'IDENTITY_CHANGED', message: 'You were signed out. Sign in and try again.' }],
  ])('%s', (_name, error, expected) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(opErrorOf(error)).toEqual(expected)
      expect(logged).not.toHaveBeenCalled()
    } finally {
      logged.mockRestore()
    }
  })
})

// Wrong behaviour caught: every page asked whether "no error" meant a sign-out, and better-convex logged an
// "unclassified error: undefined" on the dev server for each of them, hiding real errors.
test('no error is no sign-out and logs nothing', () => {
  // better-convex logs unclassified errors only when NODE_ENV is development, as on the dev server.
  vi.stubEnv('NODE_ENV', 'development')
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(isSignInRequired(undefined)).toBe(false)
    expect(isSignInRequired(normalizeConvexError(new ConvexError({ code: 'FORBIDDEN', key: 'errors.signInRequired', message: 'Bitte melde dich an.' }), { functionName: 'sites:meta' }))).toBe(true)
    expect(logged).not.toHaveBeenCalled()
  } finally {
    logged.mockRestore()
    vi.unstubAllEnvs()
  }
})

// Wrong behaviour caught: a cancelled "Update website now" showed the fallback sentence alone as an error toast.
test('a cancelled website update stays silent', async () => {
  mocks.toasts.length = 0
  mocks.actionError = new ConvexCallError({ kind: 'unknown', code: 'CANCELLED', message: 'Convex action cancelled: its owning scope was disposed.', functionName: 'refresh:urgentRefresh', outcome: 'not-sent' })
  await useUpdateSite(() => 'demo').run()
  expect(mocks.toasts).toEqual([])
})

// Wrong behaviour caught: the message after saving ignores what the server says about the other languages, so a
// German edit that leaves German texts on the English site reads as fully done (onboard-3, P5); or a German-only
// draft goes online through "Veröffentlichen" without saying that its page is missing in English (romi-4).
test('a save, a create and a publish add what the other languages show; a draft save does not', async () => {
  const translation = [{ locale: 'en', page: 'shown', missing: 1, outdated: 0 }]
  mocks.toasts.length = 0
  mocks.results.set('entries.save', { entry: 'e', rev: 2, change: 'c1', translation })
  mocks.results.set('entries.create', { entry: 'e', state: 'live', translation })
  mocks.results.set('entries.publish', { entry: 'e', lifeRev: 2, translation: [{ locale: 'en', page: 'hidden', missing: 2, outdated: 0 }] })
  await ops.saveEntry({ entry: 'e', baseRev: 1, fields: {}, op: 'o', main: 'de' })
  await ops.createEntry({ brick: 'b', data: {}, op: 'o', main: 'de' })
  await ops.saveEntry({ entry: 'e', baseRev: 1, fields: {}, op: 'o', main: 'de', draft: true })
  await ops.publishEntry('e', 1, { timeZone: 'Europe/Vienna', main: 'de' })
  const note = 'The English website shows the new texts in German until they are translated.'
  expect(mocks.toasts.map((t) => t.text)).toEqual([
    `Saved. On the website in about a minute. If it still shows the old version, reload it once. ${note}`, `Created. On the website in about a minute. If it still shows the old version, reload it once. ${note}`, 'Draft saved.',
    'Published. On the website in about a minute. If it still shows the old version, reload it once. In English, the page appears only once all needed texts are translated.',
  ])
})

// Wrong behaviour caught: a new entry saved as a draft, planned or published says the same thing ("Created."), so the
// person cannot tell whether it is on the website; a planned one shows a time in the wrong zone.
test.each([
  ['published', { publish: {} }, { entry: 'e', state: 'live' }, 'Published. On the website in about a minute. If it still shows the old version, reload it once.'],
  ['a draft', {}, { entry: 'e', state: 'draft' }, 'Saved as a draft.'],
  ['planned', { publish: { at: Date.parse('2026-10-16T07:00:00Z') } }, { entry: 'e', state: 'draft', publishAt: Date.parse('2026-10-16T07:00:00Z') }, 'Scheduled. Goes live 16 Oct, 09:00.'],
])('creating an entry with drafts, %s, says so', async (_name, options, result, text) => {
  mocks.toasts.length = 0
  mocks.results.set('entries.create', result)
  await ops.createEntry({ brick: 'b', data: {}, op: 'o', main: 'de', timeZone: 'Europe/Vienna', label: 'Saved.', ...options })
  expect(mocks.toasts.map((t) => t.text)).toEqual([text])
})

// Slice 4, A2b. Wrong behaviour caught: an add that waits for a yes comes back without its draft, so the form forgets the
// entry it made and a second Speichern adds another one instead of correcting the draft.
test('an add sent for review hands back its draft with the request', async () => {
  mocks.toasts.length = 0
  mocks.results.set('entries.create', { entry: 'e', rev: 1, state: 'draft', ...proposal })
  expect(await ops.createEntry({ brick: 'b', data: {}, op: 'o', main: 'de', publish: {} })).toEqual({ proposal: 'p1', entry: 'e', rev: 1 })
  expect(mocks.toasts.map((m) => m.text)).toEqual(['Sent. It waits for a yes from the owner.'])
})

// Round Q-19. Wrong behaviour caught: a closure that was in effect, taken back or ended on Today, says "Planned change
// cancelled.", so the owner wonders whether the website changed; the pick sheet, which shows its own result, gets a
// toast under its modal dialog.
test.each([
  ['a today-only change that holds, taken back', 'taken', ['Taken back.']],
  ['a longer change that holds, ended now', 'ended', ['Ended.']],
  ['a change that waits', undefined, ['Taken back.']],
  ['the pick sheet says it itself', null, []],
] as const)('the cancel of %s says so', async (_name, said, toasts) => {
  mocks.toasts.length = 0
  mocks.results.set('datedChanges.cancel', null)
  await ops.cancelChange('c1', 'hours.closedToday', said)
  expect(mocks.toasts.map((t) => t.text)).toEqual(toasts)
})

// Slice 7, item 40. Wrong behaviour caught: after a restore the toast said only "Restored. On the website in about a
// minute", also for an entry that came back as a draft, so the person believed it was online.
test.each([
  ['a draft', { state: 'draft' }, 'Restored as a draft.'],
  ['online', { state: 'online' }, 'Restored and online.'],
  ['ended', { state: 'ended' }, 'Restored. The website does not show it: its time is over.'],
] as const)('a restore says what the entry came back as: %s', async (_case, answer, text) => {
  mocks.toasts.length = 0
  mocks.results.set('entries.restore', { entry: 'e', contentRev: 3, lifeRev: 3, ...answer })
  await ops.restoreEntry('e', 2)
  expect(mocks.toasts.map((m) => m.text)).toEqual([text])
})
