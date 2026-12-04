<!-- A calendar date with "Heute"/"Morgen" in the site's time zone (UI.md 5). The browser's own date
     picker is the control: on a phone it is the system wheel, on a laptop a calendar popup. -->
<script setup lang="ts">
import { computed, inject, nextTick, ref, type Ref } from 'vue'
import { useI18n } from '#imports'
import type { Json } from '@lupinum/ginko'
import { addDays } from '@lupinum/ginko/internal'
import { useToday } from '@lupinum/ginko-editor'
import { Button } from '@studio/components/ui/button'
import { Input } from '@studio/components/ui/input'

const props = defineProps<{ id: string; modelValue: Json | undefined; invalid: boolean; describedBy?: string; optional?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: Json | undefined] }>()
const timeZone = inject<Ref<string>>('ginko:timeZone', ref('Europe/Vienna'))
const today = useToday(timeZone)
const { t } = useI18n()
const value = computed(() => (typeof props.modelValue === 'string' ? props.modelValue : ''))
const quick = computed(() => [{ label: t('fields.date.today'), date: today.value }, { label: t('fields.date.tomorrow'), date: addDays(today.value, 1) }])
/** "Leeren" hides itself once the field is empty: the focus goes to the date, not to <body>. */
function clear() {
  emit('update:modelValue', undefined)
  nextTick(() => document.getElementById(props.id)?.focus())
}
</script>

<template>
  <!-- The shortcuts stay on the line of the date while it fits; in a narrow column they wrap under it. -->
  <div class="flex flex-wrap items-center gap-x-2 gap-y-2">
    <Input :id="id" type="date" class="min-w-0 flex-1 basis-40" :model-value="value" :aria-invalid="invalid" :aria-describedby="describedBy" @update:model-value="emit('update:modelValue', String($event) || undefined)" />
    <div class="flex min-w-0 flex-wrap gap-1.5">
      <Button v-for="q in quick" :key="q.label" type="button" variant="secondary" size="sm" class="px-2.5 aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:ring-1 aria-pressed:ring-ring" :aria-pressed="value === q.date" @click="emit('update:modelValue', q.date)">{{ q.label }}</Button>
      <Button v-if="optional && value" type="button" variant="ghost" size="sm" @click="clear">{{ t('fields.clear') }}</Button>
    </div>
  </div>
</template>
