<!-- Synced from templates/_features/downloads/app/components/downloads/FileButton.vue by `pnpm templates sync`. Edit the source, not this copy. -->
<script setup lang="ts">
import { Download } from '@lucide/vue'

/** One document of the downloads brick as a secondary button: `label`, then file type, size and the document's
 *  language when it is not the page's ("PDF, 240 kB, English"). Another feature shows it without knowing the brick:
 *  the services page finds this file and passes a product's `sheet`, the entry its reference points to. */
const props = defineProps<{ file: GinkoItem<'downloads'>, label: string }>()
const { type, size, languageName, hreflang, mediaType } = useDownloadText()
const doc = computed(() => props.file.data)
</script>

<template>
  <Button as-child size="lg" variant="outline" class="max-sm:w-full">
    <a :href="doc.file.url" :type="mediaType(doc)" :hreflang="hreflang(doc)">
      <Download aria-hidden="true" />{{ label }}
      <span class="font-normal text-muted-foreground tabular-nums">{{ [type(doc), size(doc), languageName(doc)].filter(Boolean).join(', ') }}</span>
    </a>
  </Button>
</template>
