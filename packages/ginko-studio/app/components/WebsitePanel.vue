<!-- The panel of the website view (slice 6): the clicked entry, its badges as in its list row, the row's first action,
     the person's tasks for it (the first one filled; „<task>: aufheben“ in the place of a task the entry is done for
     today, as on Today's pick list), and the links to its page and its editor. The page holds the
     reads and the task runner; this only shows them and says what was pressed. -->
<script lang="ts">
import type { Task } from '@lupinum/ginko'

/** One offer of the panel: a task, or „Aufheben“ of the change its press made today (`lift`, as on Today's pick list). */
export type PanelItem = { task: Task; lift?: { id: string; lift?: { task?: string } } }
</script>

<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import type { RowAction, RowBadge } from '../utils/rowView'
import { shownLabel } from '../utils/labels'
import { GROW_DEFAULT } from '../utils/todayButton'
import ProposalWithdraw from './ProposalWithdraw.vue'
import { Badge } from '@studio/components/ui/badge'
import { Button } from '@studio/components/ui/button'

const props = defineProps<{
  /** The area's label; undefined when the entry is gone before it was seen (its area is unknown). */
  area?: string
  title?: string
  /** `gone`: removed (or never there); `empty`: a single not filled yet; `loading`: its read has not answered; `failed`: it failed. */
  state: 'ready' | 'gone' | 'empty' | 'loading' | 'failed'
  badges: RowBadge[]
  action?: RowAction
  /** Where the action's link goes (an `open` or `review` action). */
  actionHref?: string
  items: PanelItem[]
  /** A lift is on its way. */
  lifting?: boolean
  main: string
  /** A task that waits for the entries cannot be pressed yet. */
  waits: (task: Task) => boolean
  /** The entry's own page, when the frame shows another one. */
  page?: string
  /** The entry's editor, when the person may open it (as a text link). */
  editor?: string
  /** The entry's editor when there is no task and the person may change the entry there: one filled button. */
  edit?: string
  /** The title row has a close button (the wide panel; the sheet brings its own). */
  closable?: boolean
}>()
const emit = defineEmits<{ press: [task: Task]; lift: [change: NonNullable<PanelItem['lift']>]; go: [path: string]; close: [] }>()
const { t } = useI18n()
const reload = () => reloadNuxtApp({ force: true })
const titleShown = computed(() => props.title ?? props.area)
/** The page's one filled button: the first task that can be pressed (a lift is never it). */
const first = computed(() => props.items.find((item) => !item.lift))
</script>

<template>
  <div class="grid content-start gap-4 p-5" data-test="website-panel">
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <p v-if="area && area !== titleShown" class="text-sm text-muted-foreground">{{ area }}</p>
        <h2 v-if="titleShown" class="text-lg font-semibold break-words">{{ titleShown }}</h2>
      </div>
      <Button v-if="closable" type="button" variant="ghost" size="icon-sm" class="-mt-1 -mr-2 text-muted-foreground" :aria-label="t('ui.close')" @click="emit('close')">
        <XIcon aria-hidden="true" />
      </Button>
    </div>
    <p v-if="state === 'gone'" class="text-sm" role="status">{{ t('website.gone') }}</p>
    <p v-else-if="state === 'failed'" class="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" role="status" data-test="content-failed">
      {{ t('basics.contentFailed') }}
      <Button type="button" variant="ghost" size="sm" @click="reload">{{ t('basics.reloadPage') }}</Button>
    </p>
    <template v-else-if="state !== 'loading'">
      <p v-if="state === 'empty'" class="text-sm text-muted-foreground">{{ t('website.notFilled') }}</p>
      <div v-if="badges.length || action" class="flex flex-wrap items-center gap-1.5">
        <Badge v-for="b in badges" :key="b.key" :variant="b.tone">{{ b.text }}</Badge>
        <template v-if="action">
          <ProposalWithdraw v-if="action.kind === 'withdraw'" :proposal="action.request" :label="action.label" size="sm" class="h-8" />
          <Button v-else-if="actionHref" as-child size="sm" :variant="action.needed ? 'outline' : 'ghost'" data-test="row-action">
            <NuxtLink :to="actionHref">{{ action.label }}</NuxtLink>
          </Button>
        </template>
      </div>
      <div v-if="items.length" class="flex flex-wrap gap-2">
        <template v-for="item in items" :key="item.task.id">
          <Button
            v-if="item.lift" type="button" variant="outline" :class="GROW_DEFAULT" :disabled="lifting" @click="emit('lift', item.lift)"
          >{{ t('website.lift', { task: shownLabel(item.task.label, main) }) }}</Button>
          <Button
            v-else type="button" :variant="item === first ? 'default' : 'outline'" :class="GROW_DEFAULT"
            :disabled="waits(item.task)" @click="emit('press', item.task)"
          >{{ shownLabel(item.task.label, main) }}</Button>
        </template>
      </div>
      <Button v-else-if="edit" as-child variant="default" class="justify-self-start"><NuxtLink :to="edit">{{ t('website.edit') }}</NuxtLink></Button>
      <p v-else class="text-sm text-muted-foreground">{{ t('website.noTask') }}</p>
    </template>
    <div v-if="state !== 'gone' && (page || editor)" class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <button v-if="page" type="button" class="font-medium underline-offset-4 hover:underline" @click="emit('go', page)">{{ t('website.openPage') }}</button>
      <NuxtLink v-if="editor" :to="editor" class="font-medium underline-offset-4 hover:underline">{{ t('website.openEditor') }}</NuxtLink>
    </div>
  </div>
</template>
