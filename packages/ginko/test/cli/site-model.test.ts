import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli/index.ts'
import { collection, defineSite, f, single } from '../../src/core/index.ts'

/** Runs `ginko model` and returns the exit code, the text on stderr and the JSON line. */
async function runModel(configPath: string, argv: string[] = []) {
  const lines: string[] = []
  const stdout: string[] = []
  const code = await main(['model', '--config', configPath, ...argv], { env: {}, git: async () => '', stdout: (t) => stdout.push(t), log: (l) => lines.push(l), fetch: async () => { throw new Error('no platform call expected') } })
  return { code, text: lines.join('\n'), result: JSON.parse(stdout.join('')) as Record<string, unknown> }
}

describe('ginko model', () => {
  it('shows the restaurant template', async () => {
    const { code, text, result } = await runModel(resolve(import.meta.dirname, '../../../../templates/restaurant/ginko.config.ts'))
    expect([code, result]).toEqual([0, { ok: true, site: 'restaurant', bricks: 11, pages: 10 }])
    expect(text).toBe(RESTAURANT)
  })

  it('--json gives the model as data and no text', async () => {
    const config = defineSite({
      site: 'linde', name: 'Linde', url: 'https://linde.example', timeZone: 'Europe/Vienna',
      locales: ['de', 'en'], currency: 'EUR', week: { firstDay: 'mo', workdays: ['mo', 'tu', 'we', 'th', 'fr'] },
      pages: { home: { de: '/', en: '/en' }, kontakt: { de: '/kontakt', en: '/en/contact' } },
      bricks: {
        info: single({ label: 'Info', source: 'files', preview: 'kontakt', fields: { phone: f.text('Telefon'), note: f.text('Hinweis', { optional: true }) }, tasks: [{ id: 'closed', label: 'Heute zu', kind: 'edit', fields: ['note'], when: { from: '@today', until: '@today', name: 'ask' } }] }),
        docs: collection({ label: 'Doku', source: 'files', max: 50, order: 'manual', untranslated: 'hide', listing: { title: 'title' }, route: { de: '/doku/[slug]', en: '/en/docs/[slug]' }, fields: { title: f.text('Titel'), slug: f.slug('Adresse', { from: 'title' }) } }),
      },
    })
    const root = mkdtempSync(join(tmpdir(), 'ginko-model-'))
    const files: Record<string, string> = {
      'ginko.config.ts': `export default ${JSON.stringify(config)}\n`,
      'content/info.yml': 'phone: 01 234 56\n',
      'app/pages/index.vue': '<template><main /></template>\n',
      'app/pages/doku/[slug].vue': `<script setup lang="ts">\nconst doc = useGinkoEntry('docs', 'x')\n</script>\n`,
      'app/pages/[...slug].vue': '<template><main /></template>\n',
      'app/components/Foot.vue': `<script setup lang="ts">\nconst info = useGinko("info")\n</script>\n`,
    }
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    const { code, text, result } = await runModel(join(root, 'ginko.config.ts'), ['--json'])
    expect([code, text]).toEqual([0, ''])
    expect(result).toEqual({
      ok: true,
      site: 'linde',
      locales: ['de', 'en'],
      bricks: {
        info: {
          kind: 'single',
          label: 'Info',
          source: 'files',
          preview: 'kontakt',
          fields: {
            phone: { type: 'text', label: 'Telefon', pos: 0 },
            note: { type: 'text', label: 'Hinweis', optional: true, pos: 1 },
          },
          tasks: [
            {
              id: 'closed',
              label: 'Heute zu',
              kind: 'edit',
              fields: ['note'],
              when: { from: '@today', until: '@today', name: 'ask' },
            },
          ],
          pos: 0,
          home: 'content/info.yml',
        },
        docs: {
          kind: 'collection',
          label: 'Doku',
          source: 'files',
          max: 50,
          order: 'manual',
          untranslated: 'hide',
          listing: { title: 'title' },
          route: { de: '/doku/[slug]', en: '/en/docs/[slug]' },
          fields: {
            title: { type: 'text', label: 'Titel', pos: 0 },
            slug: { type: 'slug', label: 'Adresse', from: 'title', pos: 1 },
          },
          pos: 1,
          home: 'content/docs/',
        },
      },
      pages: [
        { file: 'app/pages/[...slug].vue', route: '/[...slug]' },
        {
          file: 'app/pages/doku/[slug].vue',
          route: '/doku/[slug]',
          paths: { de: '/doku/[slug]', en: '/en/docs/[slug]' },
        },
        { file: 'app/pages/index.vue', route: '/', paths: { de: '/', en: '/en' } },
      ],
      reads: { info: ['app/components/Foot.vue'], docs: ['app/pages/doku/[slug].vue'] },
    })
  })
})

const RESTAURANT = `restaurant · locales en (main), de, it

home · single · content/home.md
  fields      title* text, lead* longtext, image image
  read in     app/pages/index.vue

reservations · single · content/reservations.md
  preview     reservations (/reservations)
  fields      title* text, lead longtext, body markdown
  read in     app/pages/reservations.vue

site · single · content/site.md
  fields      legalName text, street text, postalCode text, city text, email text, phone text,
              registryNumber text, registryCourt text, vatId text
  tasks       edit (edit)
  read in     app/components/event/Actions.vue, app/components/site/Contact.vue,
              app/components/site/Footer.vue, app/composables/useEvents.ts,
              app/composables/usePageSeo.ts, app/pages/index.vue, app/pages/legal/[slug].vue,
              app/pages/menu/print.vue, app/pages/reservations.vue

legal · collection · content/legal/
  address     en /legal/[slug] · de /de/rechtliches/[slug] · it /it/legale/[slug]
  fields      title* text, description longtext, slug* slug(title), legalType* choice, updatedAt*
              date, body* markdown
  tasks       update (edit)
  read in     app/components/site/Footer.vue, app/pages/legal/[slug].vue

notices · collection · content/notices/
  fields      text* text, until date
  showUntil   { field: 'until', thenDelete: true }
  tasks       soldOut (create) · add (create) · remove (remove)
  read in     app/components/site/Notice.vue

hours · single · content/hours.md
  fields      week* rows(weekdays) { closed* boolean, from1 time, to1 time, from2 time, to2 time },
              closed boolean, exceptions* list { when* daterange, reason* text, from1 time, to1
              time, from2 time, to2 time }, holidayNoticeDays* number, holidays choice
  timeline    { public: ['week', 'closed'] }
  tasks       closedToday (edit, from=@today until=@today, asks name) · closure (edit, asks from
              until yearly name) · season (edit, asks from until yearly name) · newHours (edit, asks
              from) · holiday (edit) · holidaySetting (edit)
  read in     app/composables/useHours.ts

menu · collection · content/menu/
  preview     menu (/menu)
  fields      category* choice, name* text, description longtext, price* money, allergens* choices,
              veg* choice, onMenu boolean, soldOut boolean
  timeline    { public: ['price', 'soldOut'] }
  tasks       soldOut (edit, from=@today until=@today) · edit (edit) · price (edit, asks from) ·
              season (edit, asks from until yearly name) · add (create) · remove (remove)
  read in     app/composables/useMenu.ts

lunch · collection · content/lunch/
  preview     lunch (/lunch)
  fields      weekOf* date, days* rows(workdays) { dish* text, price money, allergens* choices },
              note text, pdf file
  repeats     { every: 'week', start: 'weekOf', early: 'afterWorkdays', copyLast: true, keep: 12,
              remind: { daysBefore: 1, at: '17:00' } }
  tasks       thisWeek (period current) · nextWeek (period next)
  read in     app/composables/useMenu.ts

events · collection · content/events/
  address     en /events/[slug] · de /de/veranstaltungen/[slug] · it /it/eventi/[slug]
  fields      title* text, slug* slug(title), when* daterange, start time, end time, location text,
              online text, description* markdown, price money, booking text, bookingUntil date,
              image image, soldOut boolean
  showUntil   { field: 'when' }
  tasks       add (create) · soldOut (edit) · remove (remove)
  read in     app/composables/useEvents.ts, app/pages/events/[slug].vue, app/pages/events/index.vue

gallery · single · content/gallery.md
  preview     gallery (/gallery)
  fields      images* list { image* image }
  tasks       edit (edit)
  read in     app/pages/gallery.vue, app/pages/index.vue

pages · collection · content/pages/
  address     en /[slug] · de /de/[slug] · it /it/[slug]
  fields      title* text, slug* slug(title), summary longtext, image image, actionLabel text,
              actionUrl text, body* markdown
  tasks       edit (edit) · add (create)
  read in     app/pages/[...slug].vue

pages
  app/pages/[...slug].vue       /[...slug] (not in ginko.config.ts)
  app/pages/events/[slug].vue   en /events/[slug] · de /de/veranstaltungen/[slug] · it
                                /it/eventi/[slug]
  app/pages/events/index.vue    en /events · de /de/veranstaltungen · it /it/eventi
  app/pages/gallery.vue         en /gallery · de /de/galerie · it /it/galleria
  app/pages/index.vue           en / · de /de · it /it
  app/pages/legal/[slug].vue    en /legal/[slug] · de /de/rechtliches/[slug] · it /it/legale/[slug]
  app/pages/lunch.vue           en /lunch · de /de/mittagsmenue · it /it/pranzo
  app/pages/menu/index.vue      en /menu · de /de/speisekarte · it /it/menu
  app/pages/menu/print.vue      en /menu/print · de /de/speisekarte/drucken · it /it/menu/stampa
  app/pages/reservations.vue    en /reservations · de /de/reservierung · it /it/prenotazioni

* required · everything as data: ginko model --json`
