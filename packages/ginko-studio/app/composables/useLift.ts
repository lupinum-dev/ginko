// "Aufheben" / "Jetzt beenden" of a change that holds (slice 6, rule 4): Today's line of a single and the pick list's
// row of a dish that is out today send the same cancel (`useOps().cancelChange`). The change goes, the website shows
// the normal values at once; a refusal is said in the toast, as Today says it. The cancel and the toast come in as
// arguments, so this file needs no auto-import.
import { ref } from 'vue'

type Said = 'cancelled' | 'taken' | 'ended' | null
type Cancel = { cancelChange: (change: string, task?: string, said?: Said) => Promise<void> }
type Show = (text: string, opts: { tone: 'err' }) => void

export function useLift(ops: Cancel, show: Show) {
  const lifting = ref(false)
  /** Lifts `change` (with `task` for staff, `holding[].lift.task`); `said` is the toast (see cancelChange). True when it went. */
  async function lift(change: string, task?: string, said?: Said): Promise<boolean> {
    lifting.value = true
    try {
      await ops.cancelChange(change, task, said)
      return true
    } catch (e) {
      show((e as { message: string }).message, { tone: 'err' })
      return false
    } finally {
      lifting.value = false
    }
  }
  return { lifting, lift }
}
