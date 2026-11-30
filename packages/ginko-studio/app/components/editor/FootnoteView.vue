<!-- Node view of a footnote (`[^1]`): a small raised number, as readers see it. A click opens the note: one field for its
     text (plain text; an address in it becomes a link on the site, and Markdown written in a file stays) and "Fußnote
     entfernen". The number follows the order in the text by itself (footnoteNumber). Only a footnote just inserted opens
     by itself, with an empty field; closed still empty, it goes again. Any footnote applied empty goes too. The layout
     follows LinkPopover. -->
<script setup lang="ts">
import { computed, nextTick, ref, toRaw, useId, watch } from 'vue'
import { useI18n } from '#imports'
import { footnoteNumber } from '@lupinum/ginko-editor'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Button } from '@studio/components/ui/button'
import { Input } from '@studio/components/ui/input'
import { Label } from '@studio/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@studio/components/ui/popover'
import { keepOpenOnTextFocus, useEditorTick } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const inputId = useId()
const helpId = useId()
// The editor itself, not Vue's proxy of it: a transaction made through the proxy does not match the view's state.
const editor = () => toRaw(props.editor)
const editable = editor().isEditable

const tick = useEditorTick(editor)
const number = computed(() => { void tick.value; const pos = props.getPos(); return pos === undefined ? 0 : footnoteNumber(editor().state.doc, pos) })
const note = computed(() => String(props.node.attrs.note ?? ''))

// Only the footnote the person has just inserted opens by itself (insertFootnote names it in the storage); a text that
// opens with an empty note from a file shows its number and moves no focus.
const storage = editor().storage.footnote
const fresh = ref(editable && storage.inserted === props.node.attrs.label)
if (fresh.value) storage.inserted = null
const open = ref(fresh.value)
const text = ref(note.value)
const input = ref<{ $el?: Element } | null>()
watch(open, (isOpen) => {
  if (!isOpen) {
    // A new footnote closed before it got a note goes again; an existing one stays, even with an empty note.
    if (fresh.value && !note.value.trim()) remove()
    fresh.value = false
    return
  }
  text.value = note.value
  nextTick(() => {
    const el = input.value?.$el
    if (el instanceof HTMLInputElement) el.select()
  })
})

function apply() {
  const pos = props.getPos()
  const typed = text.value.trim()
  if (pos === undefined) return
  // Applied empty, any footnote goes: a number without a note helps no reader.
  if (!typed) return remove()
  editor().commands.updateFootnote(pos, typed)
  fresh.value = false
  open.value = false
}

function remove() {
  open.value = false
  const pos = props.getPos()
  if (pos !== undefined && !editor().isDestroyed) editor().chain().removeFootnote(pos).focus().run()
}

const refocus = () => { if (!editor().isDestroyed) editor().commands.focus() }
const keepOpen = keepOpenOnTextFocus(editor, () => open.value)
</script>

<template>
  <NodeViewWrapper as="span" class="ginko-footnote" :data-selected="selected || undefined">
    <Popover v-model:open="open">
      <PopoverTrigger as-child :disabled="!editable">
        <!-- contenteditable=false: the number is one unit of the text; the cursor moves around it. -->
        <button
          type="button" contenteditable="false" :title="note"
          class="ginko-footnote-number mx-px rounded-sm bg-foreground/10 px-1 align-super text-[0.75em] leading-none font-semibold text-primary hover:bg-foreground/20"
          :aria-label="t('editor.footnote.name', { number })"
        >{{ number }}</button>
      </PopoverTrigger>
      <PopoverContent align="start" class="w-80" @close-auto-focus.prevent="refocus" @focus-outside="keepOpen">
        <form class="grid gap-3" @submit.prevent="apply">
          <div class="grid gap-2">
            <Label :for="inputId">{{ t('editor.footnote.name', { number }) }}</Label>
            <Input :id="inputId" ref="input" v-model="text" autocomplete="off" :placeholder="t('editor.footnote.placeholder')" :aria-describedby="helpId" />
            <p :id="helpId" class="text-sm text-muted-foreground">{{ t('editor.footnote.help') }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" size="sm">{{ t('editor.footnote.apply') }}</Button>
            <Button type="button" variant="ghost" size="sm" @click="remove">{{ t('editor.footnote.remove') }}</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  </NodeViewWrapper>
</template>

<style scoped>
.ginko-footnote[data-selected] .ginko-footnote-number { outline: 2px solid var(--ring); outline-offset: 1px; }
.ginko-footnote-number { cursor: pointer; }
.ginko-footnote-number:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
</style>
