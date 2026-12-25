<!-- Team (UI.md 7): members with their role, open invitations, the invite form, the site's publishing keys (made here,
     shown once), the site token, the text storage, the backup download and the site's deletion. From 1100px people are on the left and
     the site's keys, storage and backup on the right; the deletion is a danger zone below both. A person with a role sees
     one panel instead: their role, what it may do and who says yes (slice 3). The members query is skipped for them, so
     the server never answers them. -->
<script setup lang="ts">
import type { Label } from '@lupinum/ginko'
import { roleSummary } from '@lupinum/ginko/internal'
import { api } from '#convex/api'
import { opErrorOf } from '../../../../composables/useOps'
import { shownLabel } from '../../../../utils/labels'
import { whoText } from '../../../../utils/who'
import { whenText } from '../../../../utils/when'
import { budgetSizeText, sizeText } from '../../../../utils/size'
import { SITE_BUDGET } from '@lupinum/ginko/internal'
import StudioPage from '../../../../components/StudioPage.vue'
import RoleSummary from '../../../../components/RoleSummary.vue'
import KeyReviewSwitch from '../../../../components/KeyReviewSwitch.vue'
import { useCrumbs } from '../../../../composables/usePageHeader'
import { Button } from '@studio/components/ui/button'
import { Badge } from '@studio/components/ui/badge'
import { Input } from '@studio/components/ui/input'
import { Label as UiLabel } from '@studio/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@studio/components/ui/radio-group'
import { Skeleton } from '@studio/components/ui/skeleton'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@studio/components/ui/sheet'
import { ChevronRightIcon, KeyRoundIcon, LifeBuoyIcon, MailIcon, PlusIcon, UserPlusIcon } from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { NativeSelect, NativeSelectOption } from '@studio/components/ui/native-select'

definePageMeta({ layout: 'site' })

const { t, format } = useI18n()
useCrumbs(() => [{ label: t('nav.team') }])
const s = await useSiteData()
useHead(() => ({ title: t('site.title.team', { site: s.site.value?.name ?? t('site.fallback.site') }) }))
const { show } = useToast()

const team = useConvexQuery(api.members.list, () => (s.isManager.value ? { site: s.slug.value } : 'skip'))
const members = computed(() => team.data.value?.members ?? [])
const invites = computed(() => team.data.value?.invites ?? [])
const keys = computed(() => team.data.value?.keys ?? [])

const removeMember = useConvexMutation(api.members.remove)
const saveRole = useConvexMutation(api.members.setRole)
const revokeInvite = useConvexMutation(api.invites.revoke)
const createInvite = useConvexMutation(api.invites.create)
const revokePushKey = useConvexMutation(api.release.revokePushKey)
const createPushKey = useConvexMutation(api.release.createPushKey)

/** The site's roles (studio.roles in the site file), in their order: the choice when inviting and changing a role. */
const roleOptions = computed(() => Object.entries(s.schema.value?.roles ?? {}).map(([key, role]) => ({ value: key, label: shownLabel(role.label, s.main.value) })))
/** "Inhaber", the role's label, or its stored key when the site file no longer has it (that person then holds no task). */
const roleName = (role: 'owner' | 'staff', key: string | null) => (role === 'owner' ? t('site.role.owner') : roleOptions.value.find((r) => r.value === key)?.label ?? key ?? '')
/** A staff member's role key the site file does not have: the old value `staff` or a removed role (ruling 4). */
const lostRole = (key: string | null) => key !== null && !roleOptions.value.some((r) => r.value === key)
/** What such a member can do, in one sentence, in place of the raw key. */
const lostRoleText = (key: string) => (key === 'staff' ? t('site.team.noRoleYet') : t('site.team.roleGone', { role: key }))
const noEmail = computed(() => t('site.team.noEmail'))
/** A member in a sentence ("… hat keinen Zugang mehr."): the name the row shows, else the address, else "Ein Mitglied". */
const personOf = (m: { name: string | null; email: string | null }) => m.name ?? m.email ?? t('who.member')

/**
 * What a role may do alone and with an owner's yes (core `roleSummary`), as lines "Speisekarte: Preis ändern, Gericht
 * hinzufügen", worded as the invite mail and the invite page word it. A key the site file does not have gives none.
 */
function summaryOf(key: string | null): { alone: string[]; withYes: string[] } {
  const schema = s.schema.value
  if (!schema || !key || key === 'owner') return { alone: [], withYes: [] }
  const line = (g: { label: Label; tasks: Label[] }) => `${shownLabel(g.label, s.main.value)}: ${g.tasks.map((task) => shownLabel(task, s.main.value)).join(', ')}`
  const { alone, withYes } = roleSummary(schema, key)
  return { alone: alone.map(line), withYes: withYes.map(line) }
}

// A person with a role: their own panel. "Ein Ja kommt von" names the owners who gave themselves a name, never an address.
const ownRole = computed(() => (s.roleLabel.value ? shownLabel(s.roleLabel.value, s.main.value) : null))
const ownSummary = computed(() => summaryOf(s.roleKey.value))
const yesFrom = computed(() => (s.ownerNames.value.length ? t('site.team.yesFrom', { names: format.list(s.ownerNames.value) }) : t('site.team.yesFromOwner')))

/** The round initial in front of a row: the first letter of what the row shows. */
const initialOf = (m: { name: string | null; email: string | null }) => (m.name ?? m.email ?? '?').trim().charAt(0).toUpperCase() || '?'

// A member's panel (slice 3): a tap on the row opens it, from the right from 640px and from the bottom below, as the
// rest of the Studio. It says what the person may do, changes their role, shows their AI assistants and removes them.
type Member = (typeof members.value)[number]
const wide = useMediaQuery('(min-width: 640px)', { ssrWidth: 1024 })
const open = ref<string | null>(null)
const person = computed(() => members.value.find((m) => m.id === open.value) ?? null)
/** The role chosen in the panel; a lost role starts empty: never preselect a role nobody chose (ruling 4). */
const chosen = ref('')
const confirming = ref(false)
const panelError = ref<string | null>(null)
const memberBusy = computed(() => saveRole.pending.value || removeMember.pending.value)

function openPanel(m: Member) {
  chosen.value = m.roleKey !== null && !lostRole(m.roleKey) ? m.roleKey : ''
  confirming.value = false
  confirmingAssistant.value = null
  panelError.value = null
  open.value = m.id
}

/** "Maria Huber hat die Rolle Küche"; the own row "Du hast die Rolle Inhaber"; a lost role: the name alone. */
function headingOf(m: Member) {
  if (m.role === 'staff' && lostRole(m.roleKey)) return personOf(m)
  const role = roleName(m.role, m.roleKey)
  return m.you ? t('site.team.youHaveRole', { role }) : t('site.team.hasRole', { name: personOf(m), role })
}

async function saveChosen(m: Member) {
  panelError.value = null
  try {
    await saveRole.mutate({ site: s.slug.value, member: m.id, role: chosen.value })
  } catch (error) {
    panelError.value = opErrorOf(error).message
  }
}

// The row with the focused button goes away on success: the focus moves to a stable place, and a message says what happened.
const membersTitle = ref<HTMLElement | null>(null)
const inviteButton = ref<{ $el: HTMLElement } | null>(null)
const removed = ref(false)

async function confirmRemove(m: Member) {
  panelError.value = null
  try {
    await removeMember.mutate({ site: s.slug.value, member: m.id })
    show(t('site.team.memberRemoved', { email: personOf(m) }))
    removed.value = true
    open.value = null
  } catch (error) {
    panelError.value = opErrorOf(error).message
  }
}

/** Closing the panel returns the focus to its row, unless the row is gone: then to the members heading. */
function onPanelClosed(event: Event) {
  if (!removed.value) return
  event.preventDefault()
  removed.value = false
  membersTitle.value?.focus()
}

// A person's AI assistants: revoking asks once, as on the AI page.
const revokeAgentKey = useConvexMutation(api.agent.revokeKey)
const confirmingAssistant = ref<string | null>(null)
async function revokeAssistant(id: string) {
  panelError.value = null
  try {
    await revokeAgentKey.mutate({ site: s.slug.value, key: id })
    confirmingAssistant.value = null
  } catch (error) {
    panelError.value = opErrorOf(error).message
  }
}
const assistantUsed = (k: { createdAt: number; lastUsedAt: number | null }) => `${t('site.keys.createdAt', { when: when(k.createdAt) })}${usedText(k)}`

/** Invitations: revoking shows the server's message at the list (an owner may not revoke an admin's owner invite). */
const inviteError = ref<string | null>(null)
async function revoke(id: string, email: string) {
  inviteError.value = null
  try {
    await revokeInvite.mutate({ site: s.slug.value, invite: id })
    show(t('site.team.inviteRevoked', { email }))
    await nextTick()
    // "Einladen", or the address field when the invite form is open in its place.
    if (inviting.value) document.getElementById('invite-email')?.focus()
    else inviteButton.value?.$el.focus()
  } catch (error) {
    inviteError.value = opErrorOf(error).message
  }
}

/** "Erneut senden": the same create as the form, which replaces the pending invitation and mails a new link. */
async function resend(i: { email: string; role: string; roleKey: string | null }) {
  inviteError.value = null
  try {
    await createInvite.mutate({ site: s.slug.value, email: i.email, role: i.roleKey ?? i.role })
    show(t('site.team.inviteResent'))
  } catch (error) {
    inviteError.value = opErrorOf(error).message
  }
}

/** "valid until 15.10." in the site's time zone. */
const validUntil = (expiresAt: number) => t('site.team.validUntil', { date: format.date(new Date(expiresAt), { timeZone: s.schema.value?.timeZone ?? 'Europe/Vienna', day: 'numeric', month: 'numeric' }) })

// The invite form: an address and one choice, the role. Only admins may invite an owner (the server's rule).
const inviting = ref(false)
// A role with no task in the Studio (every area in files) is not offered (slice 3, W1): the person could only look.
const inviteRoles = computed(() => [
  ...roleOptions.value.filter((r) => { const own = summaryOf(r.value); return own.alone.length + own.withYes.length > 0 }),
  ...(s.role.value === 'admin' ? [{ value: 'owner', label: t('site.role.owner') }] : []),
])
const form = reactive<{ email: string; role: string }>({ email: '', role: '' })
const formError = ref<string | null>(null)

function openForm() {
  form.email = ''
  // With more than one choice the select starts empty: a preselected first role can give more rights than meant.
  form.role = inviteRoles.value.length === 1 ? inviteRoles.value[0]!.value : ''
  formError.value = null
  inviting.value = true
  // The button that opened the form goes away with it: the focus moves on to the address.
  void nextTick(() => document.getElementById('invite-email')?.focus())
}

async function sendInvite() {
  const email = form.email.trim()
  formError.value = null
  try {
    await createInvite.mutate({
      site: s.slug.value,
      email,
      role: form.role,
    })
    show(t('site.team.inviteSent', { email }))
    inviting.value = false
  } catch (error) {
    formError.value = opErrorOf(error).message
  }
}

// Publishing keys belong to the site and outlive the person who made them (removing a member does not end them).
// The keys list asks once before revoking; in a member's remove confirmation one click revokes, as that panel already asks.
type Key = (typeof keys.value)[number]
const keysOf = (member: string) => keys.value.filter((k) => k.member === member)
/** A key's times as the AI page says them ("29. Nov., 12:04"). */
const when = (ms: number) => whenText(ms, s.schema.value?.timeZone ?? 'Europe/Vienna', format)
const usedText = (k: Pick<Key, 'lastUsedAt'>) => (k.lastUsedAt ? t('site.keys.lastUsedAt', { when: when(k.lastUsedAt) }) : t('site.keys.neverUsed'))
const confirmingKey = ref<string | null>(null)
const keyError = ref<{ id: string; message: string } | null>(null)

function startRevoke(id: string) {
  keyError.value = null
  confirmingKey.value = id
}

async function revokeKey(key: Key) {
  keyError.value = null
  try {
    await revokePushKey.mutate({ site: s.slug.value, key: key.id })
    confirmingKey.value = null
    show(t('site.keys.revoked', { label: key.label }))
  } catch (error) {
    keyError.value = { id: key.id, message: opErrorOf(error).message }
  }
}

// How full the site is, also below the 80 % warning (StorageNotice). The limit is for text: files have none.
const storage = computed(() => {
  const site = s.site.value
  if (!site) return null
  const share = (used: number, limit: number) => Math.min(100, Math.round((used / limit) * 100))
  return [
    { id: 'text', text: t('site.storage.textUsed', { used: budgetSizeText(site.bytes, SITE_BUDGET.siteBytes, format.number), limit: sizeText(SITE_BUDGET.siteBytes, format.number) }), share: share(site.bytes, SITE_BUDGET.siteBytes) },
    { id: 'entries', text: t('site.storage.entriesUsed', { count: format.number(site.entryCount), limit: format.number(SITE_BUDGET.entries) }), share: share(site.entryCount, SITE_BUDGET.entries) },
  ]
})

// A new key: a name and what it is for, then the key once (the server stores only its hash). The three purposes are the
// scope sets the CLI needs: publishing (`ginko release` with its check, and the backup), backing up only (`ginko
// export`, `local:pull`), which cannot change the site, or publishing and writing content (`ginko push` writes entries
// live, so a build's key does not get it).
const SCOPES = { release: ['release', 'check', 'pull', 'export'], export: ['export'], write: ['push', 'release', 'check', 'pull', 'export'] } as const
type Purpose = keyof typeof SCOPES
const PURPOSES = Object.keys(SCOPES) as Purpose[]
const purposeText = (purpose: Purpose) => (purpose === 'write' ? t('site.keys.purposeWrite') : purpose === 'release' ? t('site.keys.purposeRelease') : t('site.keys.purposeExport'))
/** What a listed key is for, read from its scopes; a key with another set (made by an operator) gets no line. */
function purposeOf(scopes: string[]): string | null {
  if (scopes.includes('push')) return purposeText('write')
  if (scopes.includes('release')) return purposeText('release')
  return scopes.length && scopes.every((scope) => scope === 'export' || scope === 'pull') ? purposeText('export') : null
}
const keyForm = reactive<{ open: boolean; label: string; purpose: Purpose }>({ open: false, label: 'CI', purpose: 'release' })
const keyFormError = ref<string | null>(null)
const freshKey = ref<{ key: string; label: string } | null>(null)
// The form and the new key's panel each replace the button that opened them: the focus follows to what comes next.
const newKeyButton = ref<{ $el: HTMLElement } | null>(null)
const copyKeyButton = ref<{ $el: HTMLElement } | null>(null)

function openKeyForm() {
  keyForm.label = 'CI'
  keyForm.purpose = 'release'
  keyFormError.value = null
  keyForm.open = true
}

async function createKey() {
  keyFormError.value = null
  try {
    const label = keyForm.label.trim()
    const made = await createPushKey.mutate({ site: s.slug.value, label, scopes: [...SCOPES[keyForm.purpose]] })
    freshKey.value = { key: made.key, label }
    keyForm.open = false
    await nextTick()
    copyKeyButton.value?.$el.focus()
  } catch (error) {
    keyFormError.value = opErrorOf(error).message
  }
}

/** "Fertig" on the new key, or "Abbrechen" on the form: back to "Neuer Schlüssel". */
async function closeKey() {
  freshKey.value = null
  keyForm.open = false
  await nextTick()
  newKeyButton.value?.$el.focus()
}

async function copyKey(key: string) {
  try {
    await navigator.clipboard.writeText(key)
    show(t('site.keys.copied'))
  } catch {
    show(t('site.ai.copyFailed'))
  }
}

/** The last owner cannot be removed (the server refuses), so the button is not offered. */
const ownerCount = computed(() => (members.value ?? []).filter((m) => m.role === 'owner').length)
</script>

<template>
  <StudioPage :title="t('nav.team')">
    <template v-if="s.schema.value && s.isManager.value" #actions>
      <Button v-if="!inviting" ref="inviteButton" type="button" @click="openForm"><UserPlusIcon aria-hidden="true" />{{ t('site.team.invite') }}</Button>
    </template>

    <section v-if="s.schema.value && !s.isManager.value" class="grid max-w-2xl gap-3 rounded-xl border bg-card p-4" aria-labelledby="own-role-title">
      <h2 id="own-role-title" class="text-[15px] font-semibold tracking-tight [overflow-wrap:anywhere]">{{ ownRole ? t('site.team.yourRole', { role: ownRole }) : t('site.team.yourRoleNone') }}</h2>
      <RoleSummary v-if="ownRole" class="text-[13px]" v-bind="ownSummary" voice="you" rest />
      <p v-else class="text-[13px]">{{ t('site.team.noRoleOwn') }}</p>
      <p v-if="ownRole && ownSummary.withYes.length" class="text-[13px]">{{ yesFrom }}</p>
      <!-- It explains roles; a person who has none gets only the sentence above. -->
      <p v-if="ownRole" class="text-[13px] text-muted-foreground">{{ t('role.setup') }}</p>
    </section>

    <div v-else-if="s.schema.value && s.isManager.value" class="grid gap-8">
      <div class="grid gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_20rem] min-[1100px]:items-start min-[1100px]:gap-8">
        <div class="grid min-w-0 gap-6">
          <form v-if="inviting" class="grid gap-4 rounded-xl border bg-card p-4" aria-labelledby="invite-title" @submit.prevent="sendInvite">
            <h2 id="invite-title" class="text-[15px] font-semibold tracking-tight">{{ t('site.team.invite') }}</h2>
            <div class="grid max-w-md gap-1.5">
              <label for="invite-email" class="text-sm leading-snug font-medium">{{ t('site.form.email') }}</label>
              <Input id="invite-email" v-model="form.email" type="email" autocomplete="off" required :aria-invalid="!!formError" />
            </div>

            <div class="grid max-w-md gap-1.5">
              <label for="invite-role" class="text-sm leading-snug font-medium">{{ t('site.team.role') }}</label>
              <NativeSelect v-if="inviteRoles.length" id="invite-role" v-model="form.role" required>
                <NativeSelectOption v-if="!form.role" value="" disabled>{{ t('site.team.chooseRole') }}</NativeSelectOption>
                <NativeSelectOption v-for="r in inviteRoles" :key="r.value" :value="r.value">{{ r.label }}</NativeSelectOption>
              </NativeSelect>
              <p v-else id="invite-role" class="text-[13px] text-muted-foreground">{{ t('site.team.noRoles') }}</p>
              <p v-if="form.role === 'owner'" class="text-[13px] text-muted-foreground">{{ t('site.team.roleHelp.owner') }}</p>
              <RoleSummary v-else-if="form.role" class="text-[13px]" v-bind="summaryOf(form.role)" voice="owner" rest />
            </div>

            <p v-if="formError" class="font-semibold text-destructive" role="alert">{{ formError }}</p>
            <div class="flex flex-wrap gap-2">
              <Button type="submit" :disabled="createInvite.pending.value || !inviteRoles.length">{{ t('site.team.sendInvite') }}</Button>
              <Button type="button" variant="ghost" :disabled="createInvite.pending.value" @click="inviting = false">{{ t('site.common.cancel') }}</Button>
            </div>
          </form>

          <section class="overflow-hidden rounded-xl border bg-card" aria-labelledby="members-title">
            <div class="flex items-baseline gap-2 border-b px-4 py-3">
              <h2 id="members-title" ref="membersTitle" tabindex="-1" class="text-[15px] font-semibold tracking-tight outline-none">{{ t('site.team.members') }}</h2>
              <span v-if="members.length" class="text-[13px] text-muted-foreground tabular-nums" aria-hidden="true">{{ members.length }}</span>
            </div>
            <!-- Loading: rows in the shape of a member, so nothing jumps when the list arrives. -->
            <div v-if="!team.data.value" class="divide-y" aria-hidden="true">
              <div v-for="n in 2" :key="n" class="flex items-center gap-3 px-4 py-3">
                <Skeleton class="size-9 rounded-full" />
                <div class="grid flex-1 gap-1.5"><Skeleton class="h-4 w-48" /><Skeleton class="h-3 w-64 max-w-full" /></div>
              </div>
            </div>
            <ul class="m-0 list-none divide-y p-0">
              <!-- A row is one button: it opens the person's panel. -->
              <li v-for="m in members" :key="m.id">
                <button type="button" aria-haspopup="dialog" class="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-hover focus-visible:ring-3 focus-visible:ring-ring/80 focus-visible:ring-inset" @click="openPanel(m)">
                  <span class="flex size-9 flex-none items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground" aria-hidden="true">{{ initialOf(m) }}</span>
                  <span class="grid min-w-0 flex-1 gap-0.5 min-[640px]:grid-cols-[minmax(0,1fr)_auto] min-[640px]:gap-x-4">
                    <span class="grid min-w-0 gap-0.5">
                      <span class="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 font-medium min-[900px]:text-sm"><span class="[overflow-wrap:anywhere]">{{ m.name ?? m.email ?? noEmail }}</span><Badge v-if="m.you" as="span" variant="outline">{{ t('site.team.you') }}</Badge></span>
                      <!-- The name the person set (Meine Seiten), with the address below it: owners and admins see both. -->
                      <span v-if="(m.name && m.email) || m.assistants.length" class="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{{ [m.name ? m.email : null, m.assistants.length ? t('site.team.assistants', { count: m.assistants.length }) : null].filter(Boolean).join(' · ') }}</span>
                      <span v-if="m.role === 'staff' && lostRole(m.roleKey)" class="mt-1 text-[13px] text-muted-foreground">{{ lostRoleText(m.roleKey!) }}</span>
                    </span>
                    <span class="flex items-center gap-1 max-[639px]:mt-1 min-[640px]:self-start">
                      <Badge v-if="m.role === 'owner' || !lostRole(m.roleKey)" as="span" :variant="m.role === 'owner' ? 'info' : 'soft'">{{ roleName(m.role, m.roleKey) }}</Badge>
                    </span>
                  </span>
                  <ChevronRightIcon class="mt-2 size-4 flex-none text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
              <!-- The platform's admins have access without a membership: the owner sees that the agency can help. -->
              <li v-if="team.data.value?.support" class="flex items-start gap-3 px-4 py-3">
                <span class="flex size-9 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><LifeBuoyIcon class="size-4" /></span>
                <div class="grid min-w-0 gap-0.5">
                  <p class="font-medium min-[900px]:text-sm">{{ t('who.platform') }}</p>
                  <p class="text-[13px] text-muted-foreground">{{ t('site.team.supportText') }}</p>
                </div>
              </li>
            </ul>
            <p class="border-t px-4 py-3 text-[13px] text-muted-foreground">{{ t('site.team.assistantsNote') }}</p>
          </section>

          <Sheet :open="person !== null" @update:open="(value) => { if (!value) open = null }">
            <SheetContent v-if="person" :side="wide ? 'right' : 'bottom'" :class="['gap-5 overflow-y-auto p-4', wide ? 'w-full sm:max-w-md' : 'max-h-[85vh] rounded-t-2xl']" aria-describedby="undefined" @close-auto-focus="onPanelClosed">
              <SheetHeader class="p-0 pr-8"><SheetTitle class="text-[15px] [overflow-wrap:anywhere]">{{ headingOf(person) }}</SheetTitle></SheetHeader>

              <p v-if="person.role === 'owner'" class="text-[13px] text-muted-foreground">{{ t('role.ownerAll') }}</p>
              <p v-else-if="lostRole(person.roleKey)" class="text-[13px] text-muted-foreground">{{ lostRoleText(person.roleKey!) }}</p>
              <RoleSummary v-else class="text-[13px]" v-bind="summaryOf(person.roleKey)" voice="owner" rest />

              <div v-if="person.role === 'staff' && roleOptions.length" class="grid gap-1.5">
                <label :for="`member-role-${person.id}`" class="text-sm leading-snug font-medium">{{ t('site.team.changeRole') }}</label>
                <NativeSelect :id="`member-role-${person.id}`" v-model="chosen">
                  <NativeSelectOption v-if="!chosen" value="" disabled>{{ t('site.team.chooseRole') }}</NativeSelectOption>
                  <NativeSelectOption v-for="r in roleOptions" :key="r.value" :value="r.value">{{ r.label }}</NativeSelectOption>
                </NativeSelect>
                <RoleSummary v-if="chosen && chosen !== person.roleKey" class="text-[13px]" v-bind="summaryOf(chosen)" voice="owner" rest />
                <Button type="button" size="sm" class="justify-self-start" :disabled="memberBusy || !chosen || chosen === person.roleKey" @click="saveChosen(person)">{{ t('site.common.save') }}</Button>
              </div>

              <section v-if="person.assistants.length" class="grid gap-2" :aria-label="person.you ? t('site.team.yourAssistants') : t('site.team.assistantsOf', { name: personOf(person) })">
                <h3 class="text-sm font-medium [overflow-wrap:anywhere]">{{ person.you ? t('site.team.yourAssistants') : t('site.team.assistantsOf', { name: personOf(person) }) }}</h3>
                <ul class="m-0 grid list-none gap-3 p-0">
                  <li v-for="k in person.assistants" :key="k.id" class="grid gap-2 rounded-lg border px-3 py-2.5">
                    <div class="flex items-start gap-3">
                      <div class="grid min-w-0 flex-1 gap-0.5">
                        <p class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ k.label }}</p>
                        <p class="text-[13px] text-muted-foreground tabular-nums">{{ assistantUsed(k) }}</p>
                      </div>
                      <Button v-if="confirmingAssistant !== k.id" type="button" variant="ghost" size="sm" class="-my-1 -mr-2 flex-none text-destructive hover:text-destructive" @click="confirmingAssistant = k.id">{{ t('site.keys.revoke') }}</Button>
                    </div>
                    <KeyReviewSwitch :site="s.slug.value" :key-id="k.id" :label="k.label" :review="k.review" :may-off="true" :person="person.role === 'staff' && !person.you ? personOf(person) : null" />
                    <div v-if="confirmingAssistant === k.id" class="grid gap-2 rounded-lg bg-warning/12 px-3 py-2.5">
                      <p class="text-sm">{{ t('site.ai.revokeConfirm', { label: k.label }) }}</p>
                      <div class="flex flex-wrap gap-2">
                        <Button type="button" variant="destructive" size="sm" :disabled="revokeAgentKey.pending.value" @click="revokeAssistant(k.id)">{{ t('site.keys.revoke') }}</Button>
                        <Button type="button" variant="ghost" size="sm" @click="confirmingAssistant = null">{{ t('site.common.cancel') }}</Button>
                      </div>
                    </div>
                  </li>
                </ul>
              </section>

              <!-- Not on the own row: removing yourself by mistake locks you out; another owner or the support can do it. -->
              <template v-if="!person.you && (person.role !== 'owner' || ownerCount > 1)">
                <Button v-if="!confirming" type="button" variant="outline" size="sm" class="justify-self-start text-destructive hover:text-destructive" @click="confirming = true">{{ t('site.team.removeFromTeam', { name: personOf(person) }) }}</Button>
                <div v-else class="grid gap-2 rounded-lg bg-warning/12 px-3 py-2.5">
                  <p><I18nT k="site.team.losesAccess" :params="{ email: personOf(person), site: s.site.value?.name ?? t('site.fallback.site') }"><template #email="{ text }"><strong>{{ text }}</strong></template></I18nT></p>
                  <template v-if="keysOf(person.id).length">
                    <p class="font-medium">{{ t('site.team.keysOfMember', { email: personOf(person), count: keysOf(person.id).length }) }}</p>
                    <ul class="m-0 grid list-none gap-2 p-0">
                      <li v-for="k in keysOf(person.id)" :key="k.id" class="grid gap-1">
                        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <div class="grid min-w-0 gap-0.5">
                            <p class="font-medium [overflow-wrap:anywhere]">{{ k.label }}</p>
                            <p class="text-[13px] text-muted-foreground">{{ t('site.keys.createdAt', { when: when(k.createdAt) }) }}{{ usedText(k) }}</p>
                          </div>
                          <Button type="button" variant="ghost" size="sm" class="text-destructive hover:text-destructive" :disabled="revokePushKey.pending.value" @click="revokeKey(k)">{{ t('site.keys.revoke') }}</Button>
                        </div>
                        <p v-if="keyError?.id === k.id" class="font-semibold text-destructive" role="alert">{{ keyError.message }}</p>
                      </li>
                    </ul>
                    <p class="text-[13px] text-muted-foreground">{{ t('site.team.keysStay') }}</p>
                  </template>
                  <div class="flex flex-wrap gap-2">
                    <Button type="button" variant="destructive" size="sm" :disabled="memberBusy" @click="confirmRemove(person)">{{ t('site.common.remove') }}</Button>
                    <Button type="button" variant="ghost" size="sm" :disabled="memberBusy" @click="confirming = false">{{ t('site.common.cancel') }}</Button>
                  </div>
                </div>
              </template>

              <p v-if="panelError" class="font-semibold text-destructive" role="alert">{{ panelError }}</p>
            </SheetContent>
          </Sheet>

          <section v-if="invites.length || inviteError" class="overflow-hidden rounded-xl border bg-card" aria-labelledby="invites-title">
            <div class="flex items-baseline gap-2 border-b px-4 py-3">
              <h2 id="invites-title" class="text-[15px] font-semibold tracking-tight">{{ t('site.team.openInvites') }}</h2>
              <span v-if="invites.length" class="text-[13px] text-muted-foreground tabular-nums" aria-hidden="true">{{ invites.length }}</span>
            </div>
            <p v-if="inviteError" class="px-4 pt-3 font-semibold text-destructive" role="alert">{{ inviteError }}</p>
            <ul class="m-0 list-none divide-y p-0">
              <li v-for="i in invites" :key="i.id" class="flex items-start gap-3 px-4 py-3 max-sm:flex-wrap">
                <span class="flex size-9 flex-none items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><MailIcon class="size-4" /></span>
                <div class="grid min-w-0 flex-1 gap-0.5">
                  <p class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ i.email }}</p>
                  <p class="text-[13px] text-muted-foreground">{{ roleName(i.role, i.roleKey) }}, {{ validUntil(i.expiresAt) }}</p>
                </div>
                <!-- Phones: under the address, which would otherwise break after every letter. -->
                <div class="flex flex-none flex-wrap gap-1 max-sm:basis-full max-sm:pl-12 sm:justify-end">
                  <Button type="button" variant="outline" size="sm" :disabled="revokeInvite.pending.value" @click="revoke(i.id, i.email)">{{ t('site.team.revokeInvite') }}</Button>
                  <Button type="button" variant="ghost" size="sm" :disabled="createInvite.pending.value" @click="resend(i)">{{ t('site.team.resendInvite') }}</Button>
                </div>
              </li>
            </ul>
          </section>

          <!-- What each role may do, from the site file: the owner first, then every role in the file's order. -->
          <section class="overflow-hidden rounded-xl border bg-card" aria-labelledby="roles-title">
            <div class="grid gap-1 border-b px-4 py-3">
              <div class="flex items-baseline gap-2">
                <h2 id="roles-title" class="text-[15px] font-semibold tracking-tight">{{ t('site.team.roles') }}</h2>
                <span class="text-[13px] text-muted-foreground tabular-nums" aria-hidden="true">{{ roleOptions.length + 1 }}</span>
              </div>
              <p class="text-[13px] text-muted-foreground">{{ t('site.team.rolesLede') }}</p>
            </div>
            <ul class="m-0 list-none divide-y p-0">
              <li class="grid gap-1 px-4 py-3">
                <h3 class="font-medium min-[900px]:text-sm">{{ t('site.role.owner') }}</h3>
                <p class="text-[13px] text-muted-foreground">{{ t('role.ownerAll') }}</p>
              </li>
              <li v-for="r in roleOptions" :key="r.value" class="grid gap-1 px-4 py-3">
                <h3 class="font-medium min-[900px]:text-sm">{{ r.label }}</h3>
                <RoleSummary class="text-[13px]" v-bind="summaryOf(r.value)" voice="owner" />
              </li>
            </ul>
            <p class="border-t px-4 py-3 text-[13px] text-muted-foreground">{{ roleOptions.length ? t('role.setup') : t('site.team.noRoles') }}</p>
          </section>
        </div>

        <div class="grid min-w-0 gap-4">
          <section class="overflow-hidden rounded-xl border bg-card" aria-labelledby="keys-title">
            <div class="grid gap-1 px-4 pt-3 pb-3">
              <h2 id="keys-title" class="text-[15px] font-semibold tracking-tight">{{ t('site.keys.heading') }}</h2>
              <p class="text-[13px] text-muted-foreground">{{ t('site.keys.lead') }}</p>
            </div>

            <!-- The new key, once: leaving the page or "Fertig" loses it. -->
            <div v-if="freshKey" class="mx-4 mb-4 grid gap-3 rounded-lg border border-primary/40 bg-accent/40 p-3">
              <p class="font-medium [overflow-wrap:anywhere] min-[900px]:text-sm">{{ freshKey.label }}</p>
              <p class="text-[13px] font-medium">{{ t('site.keys.once') }}</p>
              <pre class="m-0 select-all whitespace-pre-wrap rounded-md bg-background px-3 py-2 font-mono text-[13px] [overflow-wrap:anywhere]">{{ freshKey.key }}</pre>
              <div class="flex flex-wrap gap-2">
                <Button ref="copyKeyButton" type="button" size="sm" @click="copyKey(freshKey.key)">{{ t('site.keys.copy') }}</Button>
                <Button type="button" variant="outline" size="sm" @click="closeKey">{{ t('site.common.done') }}</Button>
              </div>
            </div>

            <p v-if="!keys.length && !freshKey && !keyForm.open" class="px-4 pb-3 text-[13px] text-muted-foreground">{{ t('site.keys.none') }}</p>
            <ul v-if="keys.length" class="m-0 list-none divide-y border-t p-0">
              <li v-for="k in keys" :key="k.id" class="grid gap-2 px-4 py-3">
                <div class="flex items-start gap-3">
                  <KeyRoundIcon class="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />
                  <div class="grid min-w-0 flex-1 gap-0.5">
                    <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium"><span class="[overflow-wrap:anywhere]">{{ k.label }}</span><Badge v-if="purposeOf(k.scopes)" as="span" variant="soft">{{ purposeOf(k.scopes) }}</Badge></p>
                    <p class="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{{ t('site.keys.createdBy', { when: when(k.createdAt), who: whoText(k.by, t) }) }}{{ usedText(k) }}</p>
                  </div>
                  <Button v-if="confirmingKey !== k.id" type="button" variant="ghost" size="sm" class="-my-1 -mr-2 flex-none text-destructive hover:text-destructive" @click="startRevoke(k.id)">{{ t('site.keys.revoke') }}</Button>
                </div>
                <div v-if="confirmingKey === k.id" class="grid gap-2 rounded-lg bg-warning/12 px-3 py-2.5">
                  <p class="text-sm">{{ t('site.keys.revokeConfirm', { label: k.label }) }}</p>
                  <div class="flex flex-wrap gap-2">
                    <Button type="button" variant="destructive" size="sm" :disabled="revokePushKey.pending.value" @click="revokeKey(k)">{{ t('site.keys.revoke') }}</Button>
                    <Button type="button" variant="ghost" size="sm" @click="confirmingKey = null">{{ t('site.common.cancel') }}</Button>
                  </div>
                </div>
                <p v-if="keyError?.id === k.id" class="font-semibold text-destructive" role="alert">{{ keyError.message }}</p>
              </li>
            </ul>

            <div v-if="!keyForm.open && !freshKey" class="border-t px-4 py-3">
              <Button ref="newKeyButton" type="button" variant="outline" size="sm" @click="openKeyForm"><PlusIcon aria-hidden="true" />{{ t('site.keys.new') }}</Button>
            </div>
            <form v-else-if="keyForm.open" class="grid gap-4 border-t p-4" @submit.prevent="createKey">
              <div class="grid gap-1.5">
                <label for="key-label" class="text-sm leading-snug font-medium">{{ t('site.keys.name') }}</label>
                <Input id="key-label" v-model="keyForm.label" maxlength="60" required autocomplete="off" aria-describedby="key-label-hint" :aria-invalid="!!keyFormError" />
                <p id="key-label-hint" class="text-[13px] text-muted-foreground">{{ t('site.keys.nameHint') }}</p>
              </div>
              <div class="grid gap-2">
                <p id="key-purpose-label" class="text-sm font-medium">{{ t('site.keys.purpose') }}</p>
                <RadioGroup :model-value="keyForm.purpose" class="grid gap-2" aria-labelledby="key-purpose-label" @update:model-value="(next) => { if (next === 'release' || next === 'export' || next === 'write') keyForm.purpose = next }">
                  <UiLabel v-for="purpose in PURPOSES" :key="purpose" :for="`key-purpose-${purpose}`" class="min-h-10 cursor-pointer gap-2 rounded-md border border-input px-3 py-2 has-[[data-state=checked]]:border-ring has-[[data-state=checked]]:bg-accent pointer-coarse:min-h-11">
                    <RadioGroupItem :id="`key-purpose-${purpose}`" :value="purpose" />{{ purposeText(purpose) }}
                  </UiLabel>
                </RadioGroup>
              </div>
              <p v-if="keyFormError" class="font-semibold text-destructive" role="alert">{{ keyFormError }}</p>
              <div class="flex flex-wrap gap-2">
                <Button type="submit" size="sm" :disabled="createPushKey.pending.value">{{ t('site.keys.create') }}</Button>
                <Button type="button" variant="ghost" size="sm" :disabled="createPushKey.pending.value" @click="closeKey">{{ t('site.common.cancel') }}</Button>
              </div>
            </form>
          </section>

          <section v-if="storage" class="grid gap-3 rounded-xl border bg-card px-4 py-3 pb-4" aria-labelledby="storage-title">
            <h2 id="storage-title" class="text-[15px] font-semibold tracking-tight">{{ t('site.storage.title') }}</h2>
            <div v-for="row in storage" :key="row.id" class="grid gap-1.5">
              <p :id="`storage-${row.id}`" class="text-[13px] tabular-nums">{{ row.text }}</p>
              <div class="h-1.5 overflow-hidden rounded-full bg-muted" role="meter" :aria-labelledby="`storage-${row.id}`" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="row.share" :aria-valuetext="row.text">
                <div :class="['h-full rounded-full', row.share >= 100 ? 'bg-destructive' : row.share >= 80 ? 'bg-warning' : 'bg-primary']" :style="{ width: `${Math.max(row.share, 1)}%` }" />
              </div>
            </div>
            <p class="text-[13px] text-muted-foreground">{{ t('site.storage.filesFree') }}</p>
          </section>

          <SiteToken v-if="s.site.value" :slug="s.slug.value" :has-token="s.site.value.hasSiteToken" />
          <SiteBackup :slug="s.slug.value" />
        </div>
      </div>

      <DeleteSite v-if="s.site.value" :slug="s.slug.value" :name="s.site.value.name" />
    </div>
  </StudioPage>
</template>
