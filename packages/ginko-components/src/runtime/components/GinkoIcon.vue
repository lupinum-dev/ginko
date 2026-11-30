<script setup lang="ts">
// The icon a text with `format: 'icon'` names (`book-open`, or the older `lucide:book-open`), drawn from the bundle's map
// (`Bundle.icons`): inline SVG in the text's colour, hidden from screen readers. An unknown name draws nothing. The body
// comes from the platform's icon set (or the file site's), never from what an editor typed.
import { computed, inject } from 'vue'
// Only the key comes from /internal: the registry copy carries it as a constant, and the site's plugin resolves the value.
import { GINKO_ICONS_KEY } from '@lupinum/ginko/internal'

const props = defineProps<{ name?: string | null }>()
const drawingOf = inject<(value: string) => { body: string; viewBox: string } | undefined>(GINKO_ICONS_KEY, () => undefined)
const drawing = computed(() => (props.name ? drawingOf(props.name) : undefined))
</script>

<template>
  <svg v-if="drawing" xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" :viewBox="drawing.viewBox" fill="currentColor" aria-hidden="true" focusable="false" class="ginko-icon" v-html="drawing.body" />
</template>
