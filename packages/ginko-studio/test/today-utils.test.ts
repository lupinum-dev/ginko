// Today's pure rules (utils/today.ts) on the restaurant: which card each task lands in, as a button or in "⋯", and
// what "Wartet auf dich" lists and the verdict counts.
import { expect, test } from 'vitest'
import { ordered, serializeSchema } from '@lupinum/ginko/internal'
import restaurant from '../../../sites/restaurant/ginko.config.ts'
import type { CollectionBrick } from '@lupinum/ginko'
import { cardsOf, pressable, rowFlags, valuesToday, verdictCount, waitingOf, type LocalDraftRow, type OwnRow, type StoppedRow } from '../app/utils/today'

const schema = serializeSchema(restaurant)
const de = (label: unknown) => (typeof label === 'string' ? label : (label as { de: string }).de)

/** The cards for a person holding `granted` (brick → task ids; '*' all) with `rows` real rows per timed brick (default 3). */
function layout(granted: Record<string, string[] | '*'>, rows: Record<string, number> = {}) {
  const parts = ordered(schema.bricks).flatMap(([key, brick]) => {
    const held = granted[key]
    const tasks = (brick.tasks ?? []).filter((t) => held === '*' || held?.includes(t.id))
    const timed = brick.kind === 'collection' && !!brick.showUntil
    return tasks.length ? [{ key, tasks, removeOnRows: timed && (rows[key] ?? 3) <= 10 }] : []
  })
  return Object.fromEntries(cardsOf(schema, parts).map((card) => [card.key, card.sections.map((x) => ({
    key: x.key, buttons: x.split.buttons.map((t) => de(t.label)), more: x.split.more.map((t) => de(t.label)),
  }))]))
}
const all = Object.fromEntries(Object.keys(schema.bricks).map((k) => [k, '*' as const]))

// Wrong behaviour caught: a task disappears from Today, a frequent task lands in "⋯", a remove task shows both on the
// rows and in "⋯", or a plan is merged into a card the person cannot see.
test.each<[string, Record<string, string[] | '*'>, Record<string, number>, Record<string, { key: string; buttons: string[]; more: string[] }[]>]>([
  ['owner, short lists', all, {}, {
    hours: [
      { key: 'hours', buttons: ['Heute geschlossen', 'Urlaub oder Ruhetag eintragen', 'Saisonzeiten eintragen', 'Neue Öffnungszeiten ab …', 'Andere Zeiten an einzelnen Tagen', 'Öffnungszeiten an Feiertagen'], more: [] },
    ],
    notices: [{ key: 'notices', buttons: ['Heute ausgebucht', 'Hinweis hinzufügen'], more: [] }],
    lunch: [{ key: 'lunch', buttons: ['Mittagsmenü dieser Woche', 'Nächste Woche eintragen'], more: [] }],
    menu: [{ key: 'menu', buttons: ['Gericht heute aus', 'Gericht bearbeiten', 'Preis ändern', 'Saisongericht', 'Gericht hinzufügen', 'Aktionspreis', 'Heute nicht auf der Karte'], more: ['Gericht entfernen'] }],
    events: [{ key: 'events', buttons: ['Veranstaltung hinzufügen', 'Veranstaltung ausgebucht'], more: [] }],
    gallery: [{ key: 'gallery', buttons: ['Fotos bearbeiten'], more: [] }],
  }],
  ['owner, 11 events: their remove task leaves the rows for "⋯"', { events: '*' }, { events: 11 }, {
    events: [{ key: 'events', buttons: ['Veranstaltung hinzufügen', 'Veranstaltung ausgebucht'], more: ['Veranstaltung entfernen'] }],
  }],
  ['staff with only "Gericht entfernen": a button, no menu', { menu: ['remove'] }, {}, {
    menu: [{ key: 'menu', buttons: ['Gericht entfernen'], more: [] }],
  }],
  ['staff with only "Neue Öffnungszeiten ab …": the hours card with that button', { hours: ['newHours'] }, {}, {
    hours: [{ key: 'hours', buttons: ['Neue Öffnungszeiten ab …'], more: [] }],
  }],
])('%s', (_name, granted, rows, cards) => {
  expect(layout(granted, rows)).toEqual(cards)
})

const own = (proposal: string, over: Partial<OwnRow> = {}) => ({ proposal, task: 'lunch.thisWeek', via: 'ui', decidedAt: null, at: null, ...over }) as OwnRow
const stopped = (entry: string, at: number) => ({ entry, at, brick: 'events' }) as StoppedRow
const draft = (key: string) => ({ key, text: key, label: key, name: key, area: 'Hinweise', time: '14:20', to: `/s/linde/all/notices/${key}` }) satisfies LocalDraftRow
const NOW = Date.UTC(2026, 9, 20, 12)
const DAY = 86_400_000

// Wrong behaviour caught: a rejected proposal ranks under a draft, staff see "Prüfen", a not-live change from weeks ago
// stays, or the verdict counts a not-live change (information) or each waiting review instead of one tile.
test.each<[string, Parameters<typeof waitingOf>[0], string[], string[], number]>([
  // A stopped plan (D104) stays however old it is and, like a change that did not go live, is not counted.
  ['rank: rejected (newest first), review, unsaved, stopped (newest first), not live (newest first)', {
    manager: true, review: 4, now: NOW,
    rejected: [{ key: 'lunch', p: own('r-old', { decidedAt: NOW - 2 * DAY }) }, { key: 'lunch', p: own('r-new', { decidedAt: NOW - DAY }) }],
    unsaved: [draft('e1'), draft('e2')],
    stopped: [stopped('s-old', NOW - 30 * DAY), stopped('s-new', NOW - DAY)],
    notLive: [{ key: 'menu', p: own('n-old', { at: NOW - 3 * DAY }) }, { key: 'menu', p: own('n-new', { decidedAt: NOW - DAY }) }],
  }, [], ['rejected r-new', 'rejected r-old', 'review 4', 'unsaved e1', 'unsaved e2', 'stopped s-new', 'stopped s-old', 'notLive n-new', 'notLive n-old'], 5],
  ['staff with a count get no review tile', { manager: false, review: 3, now: NOW, rejected: [], unsaved: [], notLive: [] }, [], [], 0],
  ['a manager with nothing to review gets none', { manager: true, review: 0, now: NOW, rejected: [], unsaved: [], notLive: [] }, [], [], 0],
  ['not live for more than 7 days is dropped; not live never counts', {
    manager: true, now: NOW, rejected: [], unsaved: [],
    notLive: [{ key: 'menu', p: own('n8', { decidedAt: NOW - 8 * DAY }) }, { key: 'menu', p: own('n6', { decidedAt: NOW - 6 * DAY }) }],
  }, [], ['notLive n6'], 0],
  ['due areas count once each', { manager: true, review: 2, now: NOW, rejected: [], unsaved: [], notLive: [] }, ['hours', 'lunch'], ['review 2'], 3],
])('%s', (_name, input, due, items, count) => {
  const waiting = waitingOf(input)
  expect(waiting.map((x) => `${x.kind} ${x.kind === 'review' ? x.count : x.kind === 'unsaved' ? x.row.key : x.kind === 'stopped' ? x.row.entry : x.p.proposal}`)).toEqual(items)
  expect(verdictCount(waiting, due)).toBe(count)
})

// Slice 6 Part B: Today reads the values of today. The entry keeps its normal values; a change with an end that holds
// today lies over them (entries.ofBricks `holding`). Wrong behaviour caught: a dish that is out today has no badge
// (the badge read the normal value, or only the fields of edit tasks and not their fixed `set`), a person with no task
// on the switch sees its badge, or "Heute geschlossen" is offered on a day that is closed already (rule 3).
const TODAY = '2026-10-08'
const menu = schema.bricks.menu as CollectionBrick
const hours = schema.bricks.hours!
const dish = { category: 'Hauptspeisen', name: { de: 'Saibling' }, price: { amount: 1350 }, onMenu: true }
const outToday = { id: 'c1', from: TODAY, until: TODAY, values: { soldOut: true } }
test.each<[string, string[], Record<string, unknown>[], string[]]>([
  ['out today through "Gericht heute aus": the badge, read from the values of today', ['soldOut'], [outToday], ['soldOut']],
  ['the normal day: no badge', ['soldOut'], [], []],
  ['a person whose tasks do not touch the switch: no badge', ['price'], [outToday], []],
])('row badge: %s', (_name, ids, holding, flags) => {
  const tasks = (menu.tasks ?? []).filter((t) => ids.includes(t.id))
  expect(rowFlags(menu, tasks, valuesToday(dish, holding as never))).toEqual(flags)
})

test('valuesToday lays the holding values over the normal ones and keeps the rest', () => {
  expect(valuesToday({ week: { mo: { closed: true } }, holidays: 'sunday' }, [{ id: 'c1', from: TODAY, until: '2026-10-12', values: { closed: true } }] as never))
    .toEqual({ week: { mo: { closed: true } }, holidays: 'sunday', closed: true })
})

test.each<[string, Record<string, unknown>, Record<string, boolean>]>([
  ['a normal day: every task', { closed: false }, { closedToday: true, closure: true, season: true }],
  ['closed today already: the today-only press is not offered, the others are', { closed: true }, { closedToday: false, closure: true, season: true }],
])('rule 3 on Today: %s', (_name, today, offered) => {
  const tasks = (hours.tasks ?? []).filter((t) => Object.hasOwn(offered, t.id))
  expect(Object.fromEntries(tasks.map((t) => [t.id, pressable(t, today as never)]))).toEqual(offered)
})
