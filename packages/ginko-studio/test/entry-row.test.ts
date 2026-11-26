// One list row (design V2 5.13 part 1, checkpoint 4 slice 1): the badges and the first action of every state the
// spec's table names, plus the three states outside it (R7). `rowView` is pure: the status comes in, words come out,
// so the list, Today and Changes (slices 4 to 6) read the same answer. Messages come from the real catalogs.
import { createFormatters, createTranslator } from '@lupinum/ginko-i18n/core'
import { compileCatalogs } from '@lupinum/ginko-i18n/compile'
import type { EntryStatus } from '@lupinum/ginko/internal'
import { describe, expect, it } from 'vitest'
import de from '../i18n/de.json'
import en from '../i18n/en.json'
import { rowView, type RowAction, type RowViewer } from '../app/utils/rowView'

const catalogs = compileCatalogs({ de: { ...de }, en: { ...en } })
const words = (language: 'de' | 'en') => ({
  t: createTranslator({ messages: catalogs[language], fallback: catalogs.de, language, timeZone: 'Europe/Vienna' }).t,
  format: createFormatters(language === 'de' ? 'de-AT' : 'en-GB', { timeZone: 'Europe/Vienna' }),
}) as Parameters<typeof rowView>[2]

const AT = Date.parse('2026-11-26T08:00:00Z')
const online = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'online', waiting })
const draft = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'draft', waiting })
const ended = (...waiting: EntryStatus['waiting']): EntryStatus => ({ now: 'ended', waiting })
// The site's day comes in with the viewer: the table reads no clock (F9).
const owner: RowViewer = { approver: true, timeZone: 'Europe/Vienna', today: '2026-11-26', canEdit: true }
const staff: RowViewer = { ...owner, approver: false }
const link = (to: 'publish' | 'day' | 'fix', label: string, needed = false): RowAction => ({ kind: 'open', do: to, label, needed })
const look: RowAction = { kind: 'review', label: 'Ansehen', needed: true }
const saveAsked = { kind: 'request', id: 'p1', op: 'save', by: 'u2', at: AT } as const
const stoppedPlan = { kind: 'stopped', at: AT, reason: { code: 'link', href: '/x' } } as const

describe('rowView', () => {
  // Wrong behaviour caught: a state shows the wrong words, a second thing that waits is hidden, the first action is not
  // the one of R5 (a stop before a request, a request before a plan, an end before unpublished changes), another staff
  // member is offered someone else's request, or a row offers a button that the person may not use, or an end button (D144).
  it.each<[string, EntryStatus, RowViewer, string[], RowAction | undefined]>([
    ['1 online, nothing waits', online(), owner, ['Online'], undefined],
    ['2 online, changes not published', online({ kind: 'unpublished', since: AT }), owner, ['Online', 'Änderungen nicht veröffentlicht'], link('publish', 'Änderungen veröffentlichen')],
    // F10: no weekday in a badge.
    ['3 online, a change for a later day', online({ kind: 'change', from: '2026-12-01', fields: ['price'] }), owner, ['Online', 'Änderungen ab 1. Dez.'], link('day', 'Tag ändern')],
    ['3b online, a change with an end', online({ kind: 'change', from: '2026-12-01', until: '2026-12-05', fields: ['price'] }), owner, ['Online', 'Änderungen: von 1. Dez. bis 5. Dez.'], link('day', 'Tage ändern')],
    // S3: a named yearly change reads like its notice heading: its name, "jedes Jahr", no year, no values.
    ['3d a named yearly change', online({ kind: 'change', from: '2027-04-15', until: '2027-06-15', yearly: true, name: 'Spargelzeit', fields: ['price'] }), owner, ['Online', 'Spargelzeit: jedes Jahr von 15. Apr. bis 15. Juni'], link('day', 'Tage ändern')],
    // F9: a day of another year than the site's day names its year.
    ['3c a change in the next year names its year', online({ kind: 'change', from: '2027-02-05', fields: ['price'] }), owner, ['Online', 'Änderungen ab 5. Feb. 2027'], link('day', 'Tag ändern')],
    ['4 online, a save request, seen by an approver', online(saveAsked), owner, ['Online', 'Änderungen warten auf ein Ja'], look],
    ['5 online until a day: no end button in a list', online({ kind: 'ends', on: '2026-11-27' }), owner, ['Online', 'Bis 27. Nov.'], undefined],
    ['6 a draft, nothing waits', draft(), owner, ['Entwurf'], undefined],
    ['7 a planned draft', draft({ kind: 'planned', at: AT }), owner, ['Geplant für 26. Nov., 09:00'], link('day', 'Tag ändern')],
    ['8 a draft with the asker\'s publish request', draft({ kind: 'request', id: 'p2', op: 'publish', by: 'u2', at: AT, mine: true }), staff, ['Wartet auf ein Ja'], { kind: 'withdraw', request: 'p2', label: 'Anfrage zurücknehmen' }],
    ['8b the same request, seen by another staff member', draft({ kind: 'request', op: 'publish' }), staff, ['Wartet auf ein Ja'], undefined],
    ['9 a stopped plan', draft(stoppedPlan), owner, ['Nicht veröffentlicht'], link('fix', 'Beheben', true)],
    ['10 ended', ended(), { ...owner, endedOn: '2026-11-25' }, ['Beendet am 25. Nov.'], undefined],
    // A week's title says the week: no "Bis …".
    ['a week\'s entry has no end badge', online({ kind: 'ends', on: '2026-11-29' }), { ...owner, repeats: true }, ['Online'], undefined],
    ['a week that is over', ended(), { ...owner, repeats: true }, ['Vorbei'], undefined],
    ['R7 online with a change that did not take effect', online({ kind: 'stopped', at: AT, reason: { code: 'failed' }, change: { from: '2026-11-25', fields: ['price'] } }), owner, ['Online', 'Änderung nicht übernommen'], link('fix', 'Beheben', true)],
    ['R7 ended with changes not published', ended({ kind: 'unpublished', since: AT }), { ...owner, endedOn: '2026-11-25' }, ['Beendet am 25. Nov.', 'Änderungen nicht veröffentlicht'], link('publish', 'Änderungen veröffentlichen')],
    ['R7 ended with a change, a period that is over', ended({ kind: 'change', from: '2026-12-01', fields: ['price'] }), owner, ['Vorbei', 'Änderungen ab 1. Dez.'], link('day', 'Tag ändern')],
    // F2: a yes for a later time. Taking offline stays a request and says its time; a draft's publish is a plan without
    // a day to change, which an approver may look at and nobody else acts on.
    ['a yes for later to take it offline', online({ kind: 'request', id: 'p3', op: 'unpublish', by: 'u2', at: AT, yesAt: AT }), owner, ['Online', 'Ja für 26. Nov., 09:00'], look],
    ['a yes for later to publish a draft, seen by an approver', draft({ kind: 'planned', at: AT, request: true }), owner, ['Geplant für 26. Nov., 09:00'], look],
    ['a yes for later to publish a draft, seen by staff', draft({ kind: 'planned', at: AT, request: true }), staff, ['Geplant für 26. Nov., 09:00'], undefined],
    // F5: a stopped dated change is not the draft's own stop.
    ['a draft whose dated change stopped keeps "Entwurf"', draft({ kind: 'stopped', at: AT, reason: { code: 'failed' }, change: { from: '2026-11-25', fields: ['price'] } }), owner, ['Entwurf', 'Änderung nicht übernommen'], link('fix', 'Beheben', true)],
    // F6: one badge per waiting thing, in the order of R5.
    ['three things wait', online({ kind: 'unpublished', since: AT }, { kind: 'change', from: '2026-12-01', fields: ['price'] }, { kind: 'ends', on: '2026-12-31' }, saveAsked), owner,
      ['Online', 'Änderungen warten auf ein Ja', 'Änderungen nicht veröffentlicht', 'Änderungen ab 1. Dez.', 'Bis 31. Dez.'], look],
    // F7: no button the person may not use.
    ['without the right to change the entry', online({ kind: 'unpublished', since: AT }), { ...staff, canEdit: false }, ['Online', 'Änderungen nicht veröffentlicht'], undefined],
    ['without the right to change the day', online({ kind: 'change', from: '2026-12-01', fields: ['price'] }), { ...staff, canEdit: false }, ['Online', 'Änderungen ab 1. Dez.'], undefined],
    ['without the right to fix a stop', draft(stoppedPlan), { ...staff, canEdit: false }, ['Nicht veröffentlicht'], undefined],
    // F13: two waiting things at once, and the asker who is also an approver.
    ['stopped and a request', draft(stoppedPlan, saveAsked), owner, ['Nicht veröffentlicht', 'Änderungen warten auf ein Ja'], link('fix', 'Beheben', true)],
    ['planned and a change', draft({ kind: 'planned', at: AT }, { kind: 'change', from: '2026-12-01', fields: ['price'] }), owner, ['Geplant für 26. Nov., 09:00', 'Änderungen ab 1. Dez.'], link('day', 'Tag ändern')],
    ['ended and a request: the request comes first', ended(saveAsked), { ...owner, endedOn: '2026-11-25' }, ['Beendet am 25. Nov.', 'Änderungen warten auf ein Ja'], look],
    ['an approver who asked takes the request back', online({ ...saveAsked, mine: true }), owner, ['Online', 'Änderungen warten auf ein Ja'], { kind: 'withdraw', request: 'p1', label: 'Anfrage zurücknehmen' }],
    ['a draft with a save request', draft(saveAsked), owner, ['Entwurf', 'Änderungen warten auf ein Ja'], look],
  ])('%s', (_, status, viewer, badges, action) => {
    const view = rowView(status, viewer, words('de'))
    expect(view.badges.map((b) => b.text)).toEqual(badges)
    expect(view.action).toEqual(action)
  })

  // Wrong behaviour caught (F6): two badges with the same words share a Vue key, so one of them is dropped or reused.
  it('keys the badges by the waiting thing, not by its words', () => {
    const view = rowView(online({ kind: 'change', from: '2026-12-01', fields: ['price'] }, { kind: 'change', from: '2026-12-01', fields: ['name'] }), owner, words('de'))
    expect(view.badges.map((b) => b.key)).toEqual(['now', 'change-0', 'change-1'])
  })

  // Wrong behaviour caught: the other requests read like changes ("Changes wait for a yes" for taking offline), or a
  // yes for later (a release member, R4) reads like a request.
  it.each<[EntryStatus, string[]]>([
    [online({ kind: 'request', id: 'p', op: 'unpublish' }), ['Online', 'Taking offline waits for a yes']],
    [online({ kind: 'request', id: 'p', op: 'remove' }), ['Online', 'Removal waits for a yes']],
    [online({ kind: 'request', id: 'p', op: 'publish' }), ['Online', 'Changes wait for a yes']],
    [online({ kind: 'request', op: 'remove', yesAt: AT }), ['Online', 'Yes for 26 Nov, 09:00']],
    [draft({ kind: 'planned', at: AT, request: true }), ['Planned for 26 Nov, 09:00']],
    [ended(), ['Ended']],
  ])('in English: %j', (status, badges) => {
    expect(rowView(status, owner, words('en')).badges.map((b) => b.text)).toEqual(badges)
  })
})
