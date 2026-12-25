// How long a message stays on the screen. The sender (vue-sonner) is replaced; the texts are the real German ones.
import { expect, test, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { useI18n } from '#imports'
import { useToast } from '../app/composables/useToast'

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }))

// Wrong behaviour caught: "Änderungen veröffentlicht." has no Rückgängig, so the two sentences after it were gone
// after 8 s, before a person had read them.
test('a long message without an action stays as long as one with an action', () => {
  const { t } = useI18n()
  const { show } = useToast()
  show(t('ops.draftSaved'))
  show(`${t('ops.changesPublished')} ${t('ops.liveHint')}`)
  expect(vi.mocked(toast.success).mock.calls.map(([, options]) => options?.duration)).toEqual([8000, 20_000])
})
