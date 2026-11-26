// "Aufheben" / "Jetzt beenden" of a change that holds (slice 6, rule 4): Today's line of a single and the pick list's
// row of a dish that is out today send the same cancel. The change goes, the website shows the normal values at once;
// a refusal is said in the toast, as Today says it.
import type { MaybeRefOrGetter } from 'vue'

export function useLift(site: MaybeRefOrGetter<string>) {
  const ops = useOps(computed(() => toValue(site)))
  const lifting = ref(false)
  /** Lifts `change` (with `task` for staff, `holding[].lift.task`). True when it went. */
  async function lift(change: string, task?: string): Promise<boolean> {
    lifting.value = true
    try {
      await ops.cancelChange(change, task)
      return true
    } catch (e) {
      useToast().show((e as { message: string }).message, { tone: 'err' })
      return false
    } finally {
      lifting.value = false
    }
  }
  return { lifting, lift }
}
