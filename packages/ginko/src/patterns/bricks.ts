// The ready-made bricks of '@lupinum/ginko/patterns'. A pattern is a function that returns a finished brick. What a
// site can choose is an option, and a brick that points to another brick takes that brick's key as an option: nothing
// is named for you.
//
//   import { events, notices, people, posts, site } from '@lupinum/ginko/patterns'
//   bricks: { site: site(), notices: notices(), team: people(), posts: posts({ authors: 'team' }), events: events() },
//   entries: { posts: '/news/[slug]', events: '/events/[slug]' },
//
// Where a brick lives and the address of its entries are in the site file (`studio`, `entries`). `extend` of
// '@lupinum/ginko' adds fields to a pattern, replaces its tasks or changes its line on Today.
//
// Each pattern is made from the function that builds its stored brick (functions.ts), so its stored names, limits
// and tasks are the ones sites already store.
import { extend, type CollectionDef, type FeedInput, type WithFeed } from '../authoring/bricks.ts'
import { defOf } from '../authoring/from-stored.ts'
import * as stored from './functions.ts'
import { both } from './hours-bricks.ts'
import { t, type TradeOptions } from './shared.ts'
import type { Fields, Label } from '../core/types.ts'

/** The brick with the fields its RSS items read; the site file's `feeds` gives the address. */
const withFeed = <F extends Fields>(brick: CollectionDef<F>, feed: FeedInput<F>): CollectionDef<F> & WithFeed => ({ ...brick, feed })

/** What every pattern takes. */
export interface PatternOptions {
  /** Replaces the brick's name in the Studio: a text, or one text per language. */
  label?: Label
}

/** Name, address, contact and social links of the organisation. A single. */
export const site = (o: PatternOptions = {}) => defOf(stored.site(o))

/** Legal texts (imprint, privacy, terms), each with its date. Their pages: `entries: { legal: '/legal/[slug]' }`. */
export const legal = (o: PatternOptions = {}) => defOf(stored.legal(o), { item: t('Rechtstext', 'a legal text', 'un texto legal', 'un texte juridique') })

/** At most 5 short notices in the owner's order; a notice with a date leaves the site after that day and is then deleted. `for: 'restaurant'` adds the quick task "Fully booked today". */
export const notices = (o: TradeOptions = {}) => defOf(stored.notices(o), { item: o.for === 'restaurant' ? both('Hinweis', 'a notice') : t('Hinweis', 'a notice', 'un aviso', 'un avis') })

const person = t('Person', 'a person', 'una persona', 'une personne')
/**
 * People in the owner's order. `pages: true` gives each person an address field (made from the name); the address
 * itself is a line in the site's `entries`: `people: '/team/[slug]'`.
 */
export function people(o: PatternOptions & { pages: true }): ReturnType<typeof peopleWithPages>
export function people(o?: PatternOptions & { pages?: false }): ReturnType<typeof peopleOnly>
export function people(o: PatternOptions & { pages?: boolean } = {}) {
  return o.pages ? peopleWithPages(o) : peopleOnly(o)
}
const peopleOnly = (o: PatternOptions) => defOf(stored.people({ label: o.label }), { item: person })
const peopleWithPages = (o: PatternOptions) => defOf(stored.people({ label: o.label, pages: true }), { item: person })

/**
 * Posts, newest first. `authors` is the key of the brick whose entries write the posts, such as a `people()` brick.
 * `max`: most posts (default 500).
 */
export const posts = <A extends string>(o: PatternOptions & { authors: A; max?: number }) => withFeed(defOf(stored.posts(o), { item: t('Beitrag', 'a post', 'un artículo', 'un article') }), { title: 'title', date: 'date', description: 'description', authors: 'authors' })

/** The people who write posts, without a page of their own: name, role, picture and a link. `posts({ authors: 'authors' })` names it. */
export const authors = (o: PatternOptions = {}) => defOf(stored.authors(o), { item: t('Autorin oder Autor', 'an author', 'un autor', 'un auteur') })

/** Releases of a product, newest first. `max`: most releases. */
export const changelog = (o: PatternOptions & { max?: number } = {}) => withFeed(defOf(stored.changelog(o), { item: t('Version', 'a release', 'una versión', 'une version') }), { title: 'version', date: 'date', description: 'body' })

/** Job ads that leave the site after their last day. Today shows how many end soon. */
export const jobs = (o: PatternOptions = {}) => extend(defOf(stored.jobs(o), { item: t('Stelle', 'a job', 'una oferta', 'une offre') }), { status: { show: 'ending' } })

/**
 * Events with date, place and booking; past events leave the site. Today shows the next one. `for: 'restaurant'`: events
 * in the house, without end time, place, online address, last booking day and the line on Today.
 */
export function events(o?: PatternOptions & { for?: undefined }): ReturnType<typeof eventsAnywhere>
export function events(o: PatternOptions & { for: 'restaurant' }): ReturnType<typeof eventsOfRestaurant>
export function events(o: TradeOptions = {}) {
  return o.for === 'restaurant' ? eventsOfRestaurant(o) : eventsAnywhere(o)
}
const eventsOfRestaurant = (o: PatternOptions) => defOf(stored.restaurantEvents({ label: o.label }), { item: both('Veranstaltung', 'an event') })
const eventsAnywhere = (o: PatternOptions) => extend(defOf(stored.events(o), { item: t('Veranstaltung', 'an event', 'un evento', 'un événement') }), { status: { show: 'next', field: 'when' } })

const session = t('Programmpunkt', 'a session', 'una sesión', 'une session')
/**
 * The programme of an event: one entry per session. `events` is the key of the events brick a session belongs to.
 * `people` is the key of the brick with the speakers; without it the speakers are a text.
 */
export function sessions<E extends string, P extends string>(o: PatternOptions & { events: E; people: P }): ReturnType<typeof sessionsWithPeople<E, P>>
export function sessions<E extends string>(o: PatternOptions & { events: E; people?: undefined }): ReturnType<typeof sessionsWithText<E>>
export function sessions(o: PatternOptions & { events: string; people?: string }) {
  return o.people !== undefined ? sessionsWithPeople({ ...o, people: o.people }) : sessionsWithText(o)
}
const sessionsWithPeople = <E extends string, P extends string>(o: PatternOptions & { events: E; people: P }) => defOf(stored.sessions(o), { item: session })
const sessionsWithText = <E extends string>(o: PatternOptions & { events: E }) => defOf(stored.sessions({ label: o.label, events: o.events }), { item: session })

/** Files for download, in the owner's order. */
export const downloads = (o: PatternOptions = {}) => defOf(stored.downloads(o), { item: t('Datei', 'a file', 'un archivo', 'un fichier') })

/** Questions and answers in the owner's order. */
export const faq = (o: PatternOptions = {}) => defOf(stored.faq(o), { item: t('Frage', 'a question', 'una pregunta', 'une question') })

/** One list of photos, in the owner's order. A single. */
export const gallery = (o: PatternOptions = {}) => defOf(stored.gallery(o))

/**
 * Weekly opening hours, other hours on single days and the choice for public holidays. A single. Today shows today's
 * hours. A closure ("Heute geschlossen", a holiday) and a season are dated changes, each a task of the brick.
 * `for: 'restaurant'`: a restaurant's wording, and a week that starts with a rest day on Monday and two periods a day.
 */
export const hours = (o: TradeOptions = {}) => defOf(stored.hours(o))

