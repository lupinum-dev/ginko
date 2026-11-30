<script setup lang="ts">
// One icon from the build-time map (modules/icons.ts). A bare name is a Lucide icon. A Lucide name the build did not see
// (picked in the Studio after the build) comes from the bundle's drawings instead; an unknown name renders nothing.
import { computed, inject } from 'vue'
import { GINKO_ICONS_KEY, iconName, type IconDrawing } from '@lupinum/ginko/internal'
import icons from '#docs-icons'

const props = defineProps<{ name: string }>()
const fromBundle = inject<(name: string) => IconDrawing | undefined>(GINKO_ICONS_KEY, () => undefined)
const icon = computed((): readonly [body: string, viewBox: string] | undefined => {
  const built = icons[props.name.includes(':') ? props.name : `lucide:${props.name}`]
  if (built) return built
  const name = iconName(props.name)
  const drawing = name ? fromBundle(name) : undefined
  return drawing && [drawing.body, drawing.viewBox]
})
</script>

<template>
  <svg v-if="icon" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" :viewBox="icon[1]" aria-hidden="true" v-html="icon[0]" />
</template>
