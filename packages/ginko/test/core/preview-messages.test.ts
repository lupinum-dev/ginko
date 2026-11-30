// The preview messages' checkers (slice 6, section 2). Wrong behaviour caught: a message the Studio or a site sends today
// is refused (the editor's preview breaks), or a malformed one is read half (a mark without an id, a marks list that is
// not a list, a count that is not a whole number, a navigation to another host, a type from the object prototype).
import { expect, test } from 'vitest'
import { readPreviewMessage } from '../../src/core/preview-messages.ts'

const session = 's1'
const bundle = { format: 4 }

test.each<[string, unknown, boolean]>([
  ['ready as today', { type: 'ginko:ready', session }, true],
  ['ready that can draw marks', { type: 'ginko:ready', session, can: ['marks'] }, true],
  ['ready with a word a newer site package knows', { type: 'ginko:ready', session, can: ['marks', 'later'] }, true],
  ['ready whose can is not a list', { type: 'ginko:ready', session, can: 'marks' }, false],
  ['preview as the editor sends it', { type: 'ginko:preview', session, site: 'linde', locale: 'de', bundle, focus: { text: 'Suppe', label: 'Name', zoom: 0.5 } }, true],
  ['preview that follows links', { type: 'ginko:preview', session, site: 'linde', locale: 'de', bundle, follow: true }, true],
  ['preview with follow false', { type: 'ginko:preview', session, site: 'linde', locale: 'de', bundle, follow: false }, false],
  ['preview without a bundle', { type: 'ginko:preview', session, site: 'linde', locale: 'de' }, false],
  ['focus as the editor sends it', { type: 'ginko:focus', session, site: 'linde', text: '', label: '', zoom: 1 }, true],
  ['navigate to a path', { type: 'ginko:navigate', session, path: '/speisekarte?x=1#a' }, true],
  ['navigate to another host', { type: 'ginko:navigate', session, path: '//evil.test/x' }, false],
  ['marks on', { type: 'ginko:marks', session, site: 'linde', on: true, bricks: ['menu', 'hours'], selected: 'menu-1' }, true],
  ['marks off', { type: 'ginko:marks', session, site: 'linde', on: false, bricks: [] }, true],
  ['marks whose bricks are not a list of names', { type: 'ginko:marks', session, site: 'linde', on: true, bricks: 'menu' }, false],
  ['marks without on', { type: 'ginko:marks', session, site: 'linde', bricks: ['menu'] }, false],
  ['mark with an id', { type: 'ginko:mark', session, id: 'menu-1' }, true],
  ['mark with an empty id', { type: 'ginko:mark', session, id: '' }, false],
  ['at a path with a count', { type: 'ginko:at', session, path: '/', marks: 3 }, true],
  ['at with a broken count', { type: 'ginko:at', session, path: '/', marks: 1.5 }, false],
  ['a message without a session', { type: 'ginko:mark', id: 'menu-1' }, false],
  ['a type from the object prototype', { type: 'toString', session }, false],
  ['another type', { type: 'ginko:other', session }, false],
  ['not an object', 'ginko:ready', false],
])('%s', (_name, data, ok) => {
  expect(readPreviewMessage(data) !== undefined).toBe(ok)
})
