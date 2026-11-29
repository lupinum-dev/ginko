<!-- The drafts of one collection on Heute (TEMPLATES 7.2), and its live entries with unpublished changes (of a single:
     its one entry), as `todayDrafts` picks them (staff their own, owners and admins all); newest first, at most five
     with the link to Content, or `limit` rows without it (the drafts line of "Wartet auf dich" has its own "{n}
     weitere"). Each has the one step that moves it on. The step follows the person's task: one under withYes sends the
     draft to review, otherwise it goes online. -->
<script setup lang="ts">
import type { Brick } from '@lupinum/ginko'
import type { Entry } from '../composables/useSiteData'
import { opErrorOf } from '../composables/useOps'
import { publishWaits, taskRef, titleOf, type Task } from '../utils/content'
import { todayDrafts } from '../utils/today'
import { whenWeekday } from '../utils/when'
import { Badge } from '@studio/components/ui/badge'
import { Button } from '@studio/components/ui/button'

const props = defineProps<{
  slug: string
  brickKey: string
  brick: Brick
  /** Every entry of the brick the page read (live ones too). */
  entries: readonly Entry[]
  /** The tasks of this brick the person may do. */
  tasks: readonly Task[]
  /** The held tasks under the role's withYes (`brick.task`). */
  withYes: ReadonlySet<string>
  /** Entries the person has an open request to publish: the request line on Heute shows them already (slice 4, R1). */
  asked: ReadonlySet<string>
  /** Owners and admins see every draft; staff only their own. */
  isManager: boolean
  main: string
  timeZone: string
  /** At most this many rows and no link to Content; without it five rows and the link when there are more. */
  limit?: number
}>()
const { t, format } = useI18n()
const ops = useOps(computed(() => props.slug))
const { show } = useToast()

const SHOWN = 5
const drafts = computed(() => todayDrafts(props.entries, props.asked, props.isManager))
const rows = computed(() => drafts.value.slice(0, props.limit ?? SHOWN))
const more = computed(() => props.limit === undefined && drafts.value.length > SHOWN)

/** The server's rule for a publish (`publishWaits`): any create or edit task the person holds under withYes. */
const review = computed(() => !props.isManager && publishWaits(props.brickKey, props.tasks, props.withYes))
/**
 * Publishing belongs to the brick's edit and create tasks: a rights search, not "the standard task". The server's
 * publish takes any create or edit task the person holds (lib/access.ts `authorizeWriter`), so any of them will do.
 */
const publishTask = computed(() => props.tasks.find((task) => task.kind === 'edit') ?? props.tasks.find((task) => task.kind === 'create'))

// Unpublished changes have no time of their own: for a later day they become a dated change (D130), which needs no step
// here (Alles bearbeiten shows it, and Heute shows it when it stopped).
const line = (e: Entry) => e.pending
  ? t('site.drafts.changesSince', { date: whenWeekday(e.pending.since, props.timeZone, format) })
  : e.publishAt !== undefined
  ? t('site.drafts.goesLive', { date: whenWeekday(e.publishAt, props.timeZone, format) })
  : t('site.drafts.since', { date: whenWeekday(e.since ?? 0, props.timeZone, format) })

/** A request to publish the draft that waits for this person's yes (F2): the row leads to it, not to a second yes. */
const waitingYes = (e: Entry) => (props.isManager && e.state === 'draft' ? e.requests?.find((r) => r.op === 'publish' && r.id && !r.mine)?.id : undefined)

/** Entries whose publish is on its way, one per row. */
const busy = reactive(new Set<string>())
async function advance(e: Entry) {
  busy.add(e._id)
  try {
    const opts = { task: publishTask.value ? taskRef(props.brickKey, publishTask.value) : undefined, timeZone: props.timeZone, main: props.main }
    if (e.pending) await ops.publishChanges(e._id, e.lifeRev, e.rev, opts)
    else await ops.publishEntry(e._id, e.lifeRev, opts)
  } catch (error) {
    show(opErrorOf(error).message, { tone: 'err' })
  } finally {
    busy.delete(e._id)
  }
}
</script>

<template>
  <div v-if="rows.length" class="grid gap-3" data-test="today-drafts">
    <ul class="m-0 list-none overflow-hidden rounded-[10px] border bg-card p-0">
      <li v-for="e in rows" :key="e._id" class="flex min-h-[54px] items-center gap-3 border-b px-3 py-2 last:border-b-0">
        <span class="grid min-w-0 flex-1 gap-0.5">
          <span class="text-sm font-medium [overflow-wrap:anywhere]">{{ titleOf(brick, e.data, main) }}</span>
          <span class="text-[13px] text-muted-foreground">{{ line(e) }}</span>
        </span>
        <template v-if="waitingYes(e)">
          <Badge variant="warning">{{ t('changes.mark.yours') }}</Badge>
          <Button as-child variant="outline" size="sm"><NuxtLink :to="`/s/${slug}/changes?request=${waitingYes(e)}`" :aria-label="`${t('site.action.look')}: ${titleOf(brick, e.data, main)}`">{{ t('site.action.look') }}</NuxtLink></Button>
        </template>
        <Button v-else type="button" variant="outline" size="sm" :disabled="busy.has(e._id)" :aria-label="`${review ? t('entry.publish.review') : t('entry.publish.go')}: ${titleOf(brick, e.data, main)}`" @click="advance(e)">{{ review ? t('entry.publish.review') : t('entry.publish.go') }}</Button>
      </li>
    </ul>
    <div v-if="more">
      <Button as-child variant="outline"><NuxtLink :to="`/s/${slug}/all/${brickKey}`">{{ t('site.drafts.all') }}</NuxtLink></Button>
    </div>
  </div>
</template>
