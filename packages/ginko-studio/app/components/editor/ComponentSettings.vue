<!-- The settings form of a component: one field per prop of the registry entry. A block shows it in a panel at the
     window's edge (ComponentView), an inline component in a popover (InlineComponentView).
     A change that passes the core's check is handed out at once (`update`); one that does not shows its
     message under the field and is not applied. With `requiredFirst` (right after insert) the required props
     come first and the others wait behind "Weitere Einstellungen". -->
<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue'
import { useI18n } from '#imports'
import { coreMessage, type ComponentRegistry } from '@lupinum/ginko/internal'
import { aliasOf, propFields, propProblemMessage, readProp, writeProp, type ComponentProps, type PropField as PropFieldType, type PropValue } from '@lupinum/ginko-editor'
import { ChevronDown } from '@lucide/vue'
import { Button } from '@studio/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@studio/components/ui/collapsible'
import PropField from './PropField.vue'
import { useStudioSite } from '../../utils/labels'

const props = defineProps<{
  tag: string
  registry: ComponentRegistry
  values: ComponentProps
  requiredFirst?: boolean
  titleId?: string
  /** Without the form's own heading (name and description of the block): the panel around it shows them. */
  hideHeading?: boolean
}>()
const emit = defineEmits<{ update: [values: ComponentProps]; convert: [tag: string, values: ComponentProps]; remove: [] }>()

const { shown: labelText } = useStudioSite()
const { t, locale } = useI18n()
const def = computed(() => props.registry[props.tag])
// A short form (`warning`) offers the prop it stands for (`Art`) first; choosing one turns the block into the long form.
const alias = computed(() => aliasOf(props.registry, props.tag))
const fields = computed<Array<[string, PropFieldType]>>(() => {
  const own = def.value ? propFields(def.value) : []
  return alias.value ? [[alias.value.prop, alias.value.field], ...own] : own
})
const shown = computed(() => (alias.value ? { ...props.values, [alias.value.prop]: alias.value.value } : props.values))
const required = computed(() => fields.value.filter(([, f]) => !f.optional))
const optional = computed(() => fields.value.filter(([, f]) => f.optional))
const more = ref(!props.requiredFirst)
const moreId = useId()

const errors = reactive<Record<string, string | undefined>>({})

function change(key: string, field: PropFieldType, value: PropValue) {
  // A cleared optional text is a prop that is not set, not an empty one.
  const next = value === '' && field.optional ? undefined : value
  if (alias.value && key === alias.value.prop) {
    emit('convert', alias.value.tag, writeProp(field, props.values, key, next))
    return
  }
  const problem = propProblemMessage(props.registry, props.tag, key, next)
  errors[key] = problem && coreMessage(locale.value, problem.key, problem.params)
  if (problem) return
  emit('update', writeProp(field, props.values, key, next))
}

/**
 * A picture from the library for an image prop. For `src`, its description also fills an empty `alt` of the component
 * (the one the page shows for this picture), in the same change.
 */
function pick(key: string, field: PropFieldType, picked: { src: string; alt: string }) {
  const problem = propProblemMessage(props.registry, props.tag, key, picked.src)
  errors[key] = problem && coreMessage(locale.value, problem.key, problem.params)
  if (problem) return
  let next = writeProp(field, props.values, key, picked.src)
  const altField = def.value?.props?.alt
  if (key === 'src' && picked.alt && altField?.type === 'text' && !readProp(altField, props.values, 'alt')) {
    next = writeProp(altField, next, 'alt', picked.alt)
    errors.alt = undefined
  }
  emit('update', next)
}
</script>

<template>
  <div class="grid gap-4">
    <div v-if="!hideHeading" class="grid gap-1">
      <h2 :id="titleId" class="text-sm font-semibold">{{ def ? labelText(def.label) : tag }}</h2>
      <p v-if="def" class="text-xs text-muted-foreground">{{ labelText(def.describe) }}</p>
    </div>

    <p v-if="!fields.length" class="text-sm text-muted-foreground">{{ t('editor.block.noSettings') }}</p>

    <section v-if="required.length" class="grid gap-3" :aria-label="t('editor.block.required')">
      <p class="text-xs font-medium text-muted-foreground">{{ t('editor.block.required') }}</p>
      <PropField
        v-for="[key, field] in required" :key="key" :name="key" :field="field" :model-value="readProp(field, shown, key)" :error="errors[key]"
        @change="change(key, field, $event)" @pick="pick(key, field, $event)"
      />
    </section>

    <Collapsible v-if="required.length && optional.length" v-model:open="more" class="grid gap-3">
      <CollapsibleTrigger as-child>
        <Button variant="ghost" size="sm" class="justify-between px-2" :aria-controls="moreId">
          {{ t('editor.block.more') }} <ChevronDown class="transition-transform" :class="more ? 'rotate-180' : ''" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent :id="moreId" class="grid gap-3">
        <PropField
          v-for="[key, field] in optional" :key="key" :name="key" :field="field" :model-value="readProp(field, shown, key)" :error="errors[key]"
          @change="change(key, field, $event)" @pick="pick(key, field, $event)"
        />
      </CollapsibleContent>
    </Collapsible>
    <template v-else>
      <PropField
        v-for="[key, field] in optional" :key="key" :name="key" :field="field" :model-value="readProp(field, shown, key)" :error="errors[key]"
        @change="change(key, field, $event)" @pick="pick(key, field, $event)"
      />
    </template>

    <div class="border-t pt-3">
      <Button type="button" variant="ghost" size="sm" class="-ml-2 text-destructive hover:text-destructive" @click="emit('remove')">{{ t('editor.block.remove') }}</Button>
    </div>
  </div>
</template>
