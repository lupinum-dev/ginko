// Shared by the gate 7 specs (templates/_features/<feature>/e2e/studio/*.spec.ts, templates/_studio/<template>/*.spec.ts):
// where the Studio and the site are, and the template's own names for a job.
import { expect, type Locator, type Page } from '@playwright/test'
export const studio = {
  /** The site's slug on the platform; the Studio opens it at /s/<slug>. */
  site: process.env.TEMPLATE_SITE ?? '',
  siteUrl: process.env.TEMPLATE_SITE_URL ?? 'http://localhost:3000',
}

/**
 * The names a template uses for one Studio job, from `{ "<key>": { <field>: … } }` in templates/_studio/<template>/jobs.json
 * (platform.ts passes them in TEMPLATE_STUDIO). The specs of a shared feature stay generic; each template says what its
 * content is called. A name that is missing stops the spec with a message that names it.
 */
export function studioJob<Field extends string>(all: Record<string, Record<string, string> | undefined>, key: string, fields: readonly Field[]): Record<Field, string> {
  const names = all[key]
  const missing = fields.filter((field) => !names?.[field])
  if (!names || missing.length) throw new Error(`templates/_studio/<template>/jobs.json needs "${key}": { ${missing.map((field) => `"${field}"`).join(', ')} } for this Studio job.`)
  return Object.fromEntries(fields.map((field) => [field, names[field]!])) as Record<Field, string>
}

export const job = <Field extends string>(key: string, fields: readonly Field[]) => studioJob(JSON.parse(process.env.TEMPLATE_STUDIO ?? '{}'), key, fields)

/**
 * "Schnell ändern" on Today: the area cards with their task buttons. A due area's row in "Wartet auf dich" repeats the
 * label of the area's first task, so a task is found here, in its card.
 */
export const quickChanges = (page: Page) => page.getByRole('region', { name: 'Schnell ändern', exact: true })
/** A task button of an area card on Today. */
export const todayTask = (page: Page, name: string) => quickChanges(page).getByRole('button', { name, exact: true })

/**
 * "Veröffentlichen …" then "Jetzt" in Inhalte (SPEC 15): typed input is saved on the way and goes online. Speichern
 * alone keeps a change off the website, and a new entry is a draft until it is published.
 */
export async function publishNow(page: Page) {
  await page.getByRole('button', { name: 'Veröffentlichen …' }).first().click()
  await page.getByRole('button', { name: 'Jetzt veröffentlichen' }).first().click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: /veröffentlicht/i }).first()).toBeVisible()
}

/**
 * Types `sentence` as a new last paragraph of a Markdown field (the Studio's text editor). The cursor goes to the end of
 * the field's content in the page, not with a key: Control+End and Meta+End do not move it on every system (on a Mac
 * Meta+End does nothing), and then the sentence lands where the click put the cursor. A sentence that is not the
 * field's last paragraph fails here at once, before anything is published.
 */
export async function appendParagraph(field: Locator, sentence: string) {
  await field.click()
  await field.evaluate((editor) => {
    let end: Node = editor
    while (end.lastChild) end = end.lastChild
    const range = document.createRange()
    if (end.nodeType === Node.TEXT_NODE) range.setStart(end, end.textContent?.length ?? 0)
    else range.setStartBefore(end)
    range.collapse(true)
    const selection = getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  })
  await field.page().keyboard.type(`\n\n${sentence}`)
  await expect(field.locator(':scope > *').last(), 'the typed sentence is the last paragraph of the field').toHaveText(sentence)
}
