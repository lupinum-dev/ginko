<!-- A key's switch "Änderungen warten auf ein Ja" (SPEC 17, D145), the same on the AI page and in a person's panel on
     Team. On for every new key. Switching off asks first, in one sentence, and changes nothing on "Abbrechen"; switching
     on asks nothing. A person with a role may switch their own key on, never off: on, it is locked. -->
<script setup lang="ts">
import { api } from '#convex/api'
import { opErrorOf } from '../composables/useOps'
import { Button } from '@studio/components/ui/button'
import { Switch } from '@studio/components/ui/switch'

const props = defineProps<{
  site: string
  keyId: string
  /** The key's name, as its row shows it. */
  label: string
  review: boolean
  /** The viewer is an owner or admin: only they may switch it off. */
  mayOff: boolean
  /** The name of the key's person when that person has a role; null for the viewer's own key or an owner's key. */
  person: string | null
  /** The viewer's own key, and what they do waits for a yes in places: the hint says that this waits here too. */
  waitsLikeYou?: boolean
}>()

const { t } = useI18n()
const setReview = useConvexMutation(api.agent.setKeyReview)
const asking = ref(false)
const error = ref<string | null>(null)
const id = computed(() => `key-review-${props.keyId}`)

async function send(review: boolean) {
  error.value = null
  try {
    await setReview.mutate({ site: props.site, key: props.keyId, review })
    asking.value = false
  } catch (e) {
    error.value = opErrorOf(e).message
  }
}

function toggle(on: boolean) {
  if (on) void send(true)
  else asking.value = true
}
</script>

<template>
  <div class="grid gap-2">
    <div class="flex items-center gap-2.5">
      <Switch :id="id" :model-value="review && !asking" :disabled="(review && !mayOff) || setReview.pending.value" @update:model-value="toggle($event === true)" />
      <label :for="id" class="text-sm">{{ t('site.ai.reviewSwitch') }}</label>
    </div>
    <p v-if="review && !mayOff" data-test="review-hint" class="text-[13px] text-muted-foreground">{{ t('site.ai.reviewLocked') }}</p>
    <p v-else-if="!review && waitsLikeYou" data-test="review-hint" class="text-[13px] text-muted-foreground">{{ t('site.ai.reviewLikeYou') }}</p>
    <div v-if="asking" class="grid gap-2 rounded-lg bg-warning/12 px-3 py-2.5">
      <p class="text-sm">{{ person ? t('site.ai.offLikePerson', { key: label, name: person }) : t('site.ai.offDirect', { key: label }) }}</p>
      <div class="flex flex-wrap gap-2">
        <Button type="button" size="sm" :disabled="setReview.pending.value" @click="send(false)">{{ t('site.ai.allowWithoutYes') }}</Button>
        <Button type="button" variant="ghost" size="sm" :disabled="setReview.pending.value" @click="asking = false">{{ t('site.common.cancel') }}</Button>
      </div>
    </div>
    <p v-if="error" class="font-semibold text-destructive" role="alert">{{ error }}</p>
  </div>
</template>
