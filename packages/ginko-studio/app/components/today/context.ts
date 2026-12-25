// What Today's cards need from the page: the site's settings and the actions that open sheets or write. The page owns
// the sheets and the writes (index.vue); the cards only ask for them.
import type { InjectionKey } from 'vue'
import type { Brick } from '@lupinum/ginko'
import type { Entry } from '../../composables/useSiteData'
import type { HeldView } from '../../composables/useTodayAreas'
import type { Task } from '../../utils/content'

export interface TodayContext {
  slug: string
  main: string
  isManager: boolean
  today: string
  timeZone: string
  /** Entries whose removal is on its way. */
  removing: ReadonlySet<string>
  /** A lift ("Aufheben", "Jetzt beenden") is on its way. */
  lifting: boolean
  entriesOf: (key: string) => Entry[]
  isTimed: (brick: Brick) => boolean
  /** Starts a task; `launcher` gets the focus back when its sheet closes (else the focused element). */
  start: (key: string, task: Task, launcher?: HTMLElement) => void
  /** The task's button waits for the entries (a week's task, a task with a day: rule 3 needs today's values; an edit of a single). */
  waits: (key: string, task: Task) => boolean
  /** Entries this person has an open request to publish (proposals.mine): the drafts list leaves them out (R1). */
  asked: ReadonlySet<string>
  /** The held tasks under the role's withYes (`brick.task`): they wait for a yes when this person does them. */
  withYes: ReadonlySet<string>
  /** Opens a listed entry in the task's sheet. */
  openRow: (key: string, task: Task, entryId: string) => void
  remove: (key: string, entry: Entry, task: Task) => void
  /** Lifts a change that holds today (datedChanges.cancel with the task the server named). */
  lift: (held: HeldView) => Promise<boolean>
  /** The entries of the cards did not load: the buttons that need them stay disabled and the card says why. */
  contentFailed: boolean
  showExpired: (key: string) => void
  expand: (key: string) => void
}

export const TODAY: InjectionKey<TodayContext> = Symbol('today')
