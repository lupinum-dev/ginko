<!-- The panel of the website view (slice 6): the clicked entry, its badges as in its list row, the row's first action,
     the person's tasks for it (the first one filled), and the links to its page and its editor. The page holds the
     reads and the task runner; this only shows them and says what was pressed. -->
<script setup lang="ts">
import type { Task } from '@lupinum/ginko'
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
  /** `gone`: removed (or never there); `empty`: a single not filled yet; `loading`: its read has not answered. */
  state: 'ready' | 'gone' | 'empty' | 'loading'
  badges: RowBadge[]
  action?: RowAction
  /** Where the action's link goes (an `open` or `review` action). */
  actionHref?: string
  tasks: Task[]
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
const emit = defineEmits<{ press: [task: Task]; go: [path: string]; close: [] }>()
const { t } = useI18n()
const titleShown = computed(() => props.title ?? props.area)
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
      <div v-if="tasks.length" class="flex flex-wrap gap-2">
        <Button
          v-for="(task, i) in tasks" :key="task.id" type="button" :variant="i === 0 ? 'default' : 'outline'" :class="GROW_DEFAULT"
          :disabled="waits(task)" @click="emit('press', task)"
        >{{ shownLabel(task.label, main) }}</Button>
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
