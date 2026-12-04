<!-- The sheets of a task runner (useTaskRunner, slice 6): the task sheet, the remove question and the pick list. Today and
     the website view place it once; what opens it is the runner. -->
<script setup lang="ts">
import type { TaskRunner } from '../composables/useTaskRunner'
import { titleOf } from '../utils/content'
import EntryRemoveDialog from './EntryRemoveDialog.vue'

const props = defineProps<{
  runner: TaskRunner
  /** The page's useSiteData. */
  site: Awaited<ReturnType<typeof useSiteData>>
}>()
const r = props.runner
const s = props.site
</script>

<template>
  <!-- An edit task opens once its entry is here, so the form starts from the stored values. -->
  <TaskSheet
    v-if="r.open && s.schema.value && (!r.open.entryId || r.openEntry || r.open.adopted) && r.copyEntry !== undefined"
    :site="s.slug.value"
    :brick-key="r.open.key"
    :brick="s.schema.value.bricks[r.open.key]!"
    :task="r.open.task"
    :entry="r.openEntry"
    :main="s.main.value"
    :locales="s.schema.value.locales"
    :schema="s.schema.value"
    :remove-task="r.removeTaskOf(r.open.key)"
    :removed="r.openRemoved"
    :may-restore="s.isManager.value || !!r.removeTaskOf(r.open.key)"
    :existing="r.existing"
    :reopen="r.open.reopen"
    :approval="!s.isManager.value && s.needsYes(r.open.key, r.open.task)"
    :period="r.open.period"
    :copy-from="r.copyEntry"
    @entry="(id) => { if (r.open) Object.assign(r.open, { entryId: id, adopted: true }) }"
    @close="r.open = null"
  />
  <EntryRemoveDialog
    v-if="r.askRemove && s.schema.value"
    :open="true" :slug="s.slug.value" :uses="r.askRemove.uses" :overflow="r.askRemove.overflow" :busy="r.removing.has(r.askRemove.entry._id)" :draft="r.askRemove.entry.state === 'draft'"
    :title="titleOf(s.schema.value.bricks[r.askRemove.key]!, r.askRemove.entry.data, s.main.value)"
    @update:open="r.askRemove = null" @confirm="r.confirmRemove"
  />
  <PickSheet
    v-if="r.picking && s.schema.value && r.pickRead.data"
    :brick="s.schema.value.bricks[r.picking.key]!"
    :task="r.picking.task"
    :entries="r.pickRead.data"
    :main="s.main.value"
    :site="s.slug.value"
    @pick="r.picked"
    @close="r.picking = null"
  />
</template>
