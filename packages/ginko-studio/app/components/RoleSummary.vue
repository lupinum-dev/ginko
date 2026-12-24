<script setup lang="ts">
// What a role may do (core `roleSummary`), worded the same in every place (slice 3): the tasks it does alone and those
// that wait for an owner's yes, one line per area. `voice` picks the headings: an owner reading about a role, or the
// person themself (own panel, invitation page). `rest` closes it on the Team screens. A role with no task in the Studio
// (every area in files) is one sentence.
const props = defineProps<{ alone: string[]; withYes: string[]; voice: 'owner' | 'you'; rest?: boolean }>()
const { t } = useI18n()

const lists = computed(() => [
  { heading: t(props.voice === 'owner' ? 'role.alone' : 'role.youAlone'), lines: props.alone },
  { heading: t(props.voice === 'owner' ? 'role.withYes' : 'role.youWithYes'), lines: props.withYes },
].filter((list) => list.lines.length))
</script>

<template>
  <div class="grid gap-2" data-test="role-summary">
    <p v-if="!lists.length">{{ t('role.nothingYet') }}</p>
    <template v-else>
      <div v-for="list in lists" :key="list.heading" class="grid gap-1">
        <p>{{ list.heading }}</p>
        <ul class="m-0 grid list-disc gap-0.5 pl-5 text-muted-foreground">
          <li v-for="line in list.lines" :key="line">{{ line }}</li>
        </ul>
      </div>
      <p v-if="rest" class="text-muted-foreground">{{ t('role.rest') }}</p>
    </template>
  </div>
</template>
