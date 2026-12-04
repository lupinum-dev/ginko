// The tool catalog of the agent door (SPEC 16), kept apart from the calls in agent.ts: which tools exist
// for a person, how the model is told about them, and the pure helpers some of them use (search text).
// A tool is listed only when the person may use it; agent.ts checks the same list again at call time.
import type { Brick, Json, Task } from '@lupinum/ginko'
import { labelOf, taskShape, type Schema } from '@lupinum/ginko/internal'
import type { Doc } from '../_generated/dataModel'
import { createdBy, type Actor } from './access'

export const HISTORY_MAX = 50
export const SEARCH_MAX = 20

/** The states `ginko_proposals` lists and filters by: its text, its input and its check use this one list. */
export const PROPOSAL_STATUS = ['open', 'applied', 'rejected', 'stale', 'withdrawn'] as const

export interface TaskTool { name: string; brick: string; task: Task; ref: string }

/** The tasks a person may run, as tool names. Admins and owners get every task; staff the tasks their role holds (SPEC 2.7). */
export function taskTools(actor: Actor): TaskTool[] {
  const schema = actor.site.schema as Schema
  const out: TaskTool[] = []
  for (const [brick, def] of Object.entries(schema.bricks)) {
    if (def.retired) continue
    for (const task of def.tasks ?? []) {
      const ref = `${brick}.${task.id}`
      if (actor.role === 'staff' && !actor.held.includes(ref)) continue
      out.push({ name: `task_${brick}_${task.id}`, brick, task, ref })
    }
  }
  return out
}

/** In every tool that makes an entry: an assistant asked to "add" what exists as a draft must not make a second one (S3). */
const READ_FIRST = 'Read the brick first (ginko_read): an entry with this title may already exist as a draft. Change that one with ginko_write (or with a task of the brick that changes an entry); do not make a second.'

/** The tool description of a task: the labels are the site's own words (main language), the rest is for the model. */
export function describeTask(brick: Brick, task: Task, main: string): string {
  const shape = taskShape(task)
  const what = task.kind === 'create' ? `Creates a new entry. ${READ_FIRST}`
    : task.kind === 'remove' ? 'Removes an entry; its id has the form <brick>/<name> (e.g. events/summer-party) and is in ginko_read.'
    : task.kind === 'period' ? `Writes the entry of ${task.period === 'current' ? 'the running' : 'the next'} week (one entry per week) and puts it on the website at once. Give day: any day inside that week. Fields you leave out stay as they are.`
    : 'pick' in task && task.pick ? 'Changes an entry; its id has the form <brick>/<name> (e.g. events/summer-party) and is in ginko_read. Fields you leave out stay as they are.'
    : 'Changes the brick. Fields you leave out stay as they are.'
  const when = shape.time === 'today' ? ' The values hold for today only and end by themselves; the entry keeps its normal values.'
    : shape.ends ? ' The values hold from the first to the last day you give and end by themselves; the entry keeps its normal values. Both days are needed. For one day, give the same day twice.'
    : ''
  return `${labelOf(task.label, main, main)} (${labelOf(brick.label, main, main)}). ${what}${when}`
}

/** A day of a task with an end (`from`, `until`) or of a period task (`day`). */
const day = (description: string) => ({ type: 'string', format: 'date', description }) as const

/**
 * The day inputs of a task tool, beside its fields: a planned change (`from`, optional); a task with both days asked
 * (`from` and `until`, required; `yearly` and `name` only when the task asks them); a period task (`day`, required). A
 * today-only task has none: the door gives today for both days. The listing and the call check read this one place.
 */
export function taskDays(task: Task): { properties: Record<string, Json>; required: string[] } {
  const shape = taskShape(task)
  if (shape.time === 'period') return { properties: { day: day('Any day (YYYY-MM-DD) inside the week you mean. The answer names the week it wrote.') }, required: ['day'] }
  if (shape.time === 'days' && shape.ends) {
    return {
      properties: {
        from: day('The first day (YYYY-MM-DD) the values hold: today or later.'),
        until: day('The last day (YYYY-MM-DD) the values hold; the day after, the entry has its normal values again.'),
        ...(shape.yearly ? { yearly: { type: 'boolean', description: 'true: the values come back every year on the same days.' } } : {}),
        ...(shape.name ? { name: { type: 'string', minLength: 1, maxLength: 60, description: 'A name for these days, e.g. "Summer break". 1 to 60 characters, not translated.' } } : {}),
      },
      required: ['from', 'until'],
    }
  }
  if (shape.time === 'days') return { properties: { from: FROM }, required: [] }
  if (shape.time === 'today' && shape.name) return { properties: { name: { type: 'string', minLength: 1, maxLength: 60, description: 'A name for today, e.g. the reason. 1 to 60 characters, not translated.' } }, required: [] }
  return { properties: {}, required: [] }
}

/**
 * A granted task of the brick and kind for staff (admins and owners need none), e.g. to undo through the door. For a
 * change of an entry the person created (`entry`), their create task of the brick serves when no edit task covers it
 * (lib/access.ts `authorize`).
 */
export function taskFor(actor: Actor, brick: string, kind: Task['kind'], fields: readonly string[] = [], entry?: Pick<Doc<'entries'>, 'createdBy'> | null): string | undefined {
  const covers = (task: Task) => task.kind === kind && (task.kind !== 'edit' || fields.every((f) => task.fields.includes(f)))
  const tools = taskTools(actor).filter((t) => t.brick === brick)
  const found = tools.find((t) => covers(t.task))?.ref
  if (found || kind !== 'edit' || !createdBy(actor, entry)) return found
  return tools.find((t) => t.task.kind === 'create')?.ref
}

/** Whether the person changes existing entries at all: owners and admins always, staff with an `edit` task, or a `create` task for the entries they made. */
export const mayEdit = (actor: Actor): boolean => actor.role !== 'staff' || taskTools(actor).some((t) => t.task.kind === 'edit' || t.task.kind === 'create')

/** The collections where this person may create entries (every new entry starts as a draft). */
export function draftBricks(actor: Actor): string[] {
  const schema = actor.site.schema as Schema
  return Object.entries(schema.bricks)
    .filter(([key, def]) => def.kind === 'collection' && !def.retired && (actor.role !== 'staff' || taskFor(actor, key, 'create') !== undefined))
    .map(([key]) => key)
}

/** A dated change (D125): the day the values start, for an entry that is online. */
export const FROM = {
  type: 'string',
  format: 'date',
  description: 'A day (YYYY-MM-DD) after today, at most a year ahead: the values start on that day as a planned change of an entry that is online; until then the website keeps the values it has. Not together with publish.',
} as const

/**
 * `publish` on every tool that creates or changes content (SPEC 15): a new entry is a draft and a change to a published
 * entry waits as unpublished changes until the person publishes it, unless the person asked for it to go online now.
 */
export const PUBLISH = {
  type: 'boolean',
  description: 'true: goes on the website at once. Only when the person asked for that. Without it a new entry is a draft and a change waits unpublished; the person publishes it in the platform.',
} as const

/** `propose` on every write tool: "show me first". */
export const PROPOSE = { type: 'boolean', description: 'true: do not change anything now; show the change to the person as a proposal they approve.' } as const

/** `request_id` on every write tool: a retry key of the assistant's choice (agent.call). With `mcp-` in front it is an op id, so at most 60 characters. */
/** How the door names an entry (checkpoint 5, D1): the same id as the bundle. */
const ENTRY_ID = 'Id of the entry as <brick>/<name>, e.g. events/summer-party (from ginko_read or ginko_search). The id of a draft follows its title until it is first published.'

export const REQUEST_ID = {
  type: 'string', pattern: '^[A-Za-z0-9_-]{1,60}$',
  description: 'Optional. Send the same value when you retry this call, so it runs only once. Letters, digits, _ and -, at most 60.',
} as const

/**
 * MCP tool hints (annotations) for the host, which may ask the person before a destructive call. In MCP,
 * destructiveHint false means "only additive updates": that holds for a new entry or draft only. Any other write may
 * overwrite a value or, as an undo of a create, remove an entry, as in the library's own door.
 */
export interface ToolHints { readOnlyHint: boolean; destructiveHint?: boolean; openWorldHint: boolean }
const READS: ToolHints = { readOnlyHint: true, openWorldHint: false }
const ADDS: ToolHints = { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
const WRITES: ToolHints = { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
/** The hints of a task tool: only a create task is additive. */
export const taskHints = (task: Task): ToolHints => (task.kind === 'create' ? ADDS : WRITES)

export interface ToolDef { name: string; description: string; inputSchema: Json; annotations: ToolHints }

const object = (properties: Record<string, Json>, required: string[] = []): Json => ({ type: 'object', properties, required, additionalProperties: false })

/** What the person's key may use besides the task tools. */
export function fixedTools(actor: Actor): ToolDef[] {
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const foreign = schema.locales.slice(1)
  const entry = { type: 'string', description: ENTRY_ID }
  const change = { type: 'string', description: 'ID of the change (from ginko_history)' }
  const tools: ToolDef[] = [
    {
      name: 'ginko_overview',
      description: 'Overview: the website, its languages, its bricks (content areas) and the tasks you may run. Also says whether your changes wait for approval before they go live. '
        + '"waiting" counts what waits: requests (changes that wait for approval: your own, and for an owner or admin also those of others that they can decide; ginko_proposals lists your own) and unpublished (entries with saved changes the website does not show yet). "more" names a count that stopped at 50.',
      inputSchema: object({}),
      annotations: READS,
    },
    {
      name: 'ginko_read',
      description: 'Reads a brick: every entry as the website shows it, drafts and entries that ended (their end date passed) too. Each entry of a collection carries its id, <brick>/<name>. Money reads as amount in the smallest unit (2190 is 21.90); write it as 21.90. '
        + 'Each entry has a status: online, draft or ended. "waiting" lists what will change the entry: planned (goes online at that time), unpublished (saved changes the website does not show yet; the values here are the published ones), request (waits for approval), change (new values from a day), stopped (a plan or change that did not go online), ends (leaves the website after that day). '
        + 'A draft has no address yet; its "notes" say what it still lacks before it can go online. Before you make an entry, look here for a draft with the same title. Change that one with ginko_write (or with a task of the brick that changes an entry); do not make a second. '
        + 'For another language, "fallback" lists the texts shown in the main language because their translation is missing; "stale" lists outdated translations, which the website still shows until they are translated again or confirmed. '
        + 'By default, an entry with its own page is left out of a language until its required texts are translated there; read the main language to find it.',
      inputSchema: object({ brick: { type: 'string', description: 'Key of the brick (from ginko_overview)' }, locale: { type: 'string', description: `Language; default is the main language (${main})` } }, ['brick']),
      annotations: READS,
    },
    {
      name: 'ginko_search',
      description: 'Searches the texts of all entries (drafts and ended entries too) for words. Case does not matter; write umlauts as "ae", "oe", "ue". Returns the entry id (<brick>/<name>), brick, label, a snippet, and status and waiting as in ginko_read.',
      inputSchema: object({
        query: { type: 'string', description: 'Search words', minLength: 1, maxLength: 200 },
        brick: { type: 'string', description: 'Search only in this brick' },
        limit: { type: 'integer', minimum: 1, maximum: SEARCH_MAX, description: `At most this many hits, default 10` },
      }, ['query']),
      annotations: READS,
    },
    {
      name: 'ginko_history',
      description: 'The latest changes to the website, newest first, with the ID that ginko_undo, ginko_version_at and ginko_revert take.',
      inputSchema: object({ limit: { type: 'integer', minimum: 1, maximum: HISTORY_MAX } }),
      annotations: READS,
    },
    {
      name: 'ginko_undo',
      description: 'Takes back one change, like the undo button in the platform. The ID comes from the answer of a task or from ginko_history. '
        + 'With proposal instead of change, it takes back an open proposal made with this key (the ID comes from the answer of the proposed write or from ginko_proposals).',
      inputSchema: object({ change, proposal: { type: 'string', description: 'ID of an open proposal of this key, instead of change' }, request_id: REQUEST_ID }),
      annotations: WRITES,
    },
    {
      name: 'ginko_version_at',
      description: 'Shows how an entry looked right after an earlier change (fields in storage format). Changes nothing. "fields" names the fields that changed since; "diff" lists what ginko_revert would change, with now as "before" and that version as "after" (empty: it is the current state).',
      inputSchema: object({ entry, change }, ['entry', 'change']),
      annotations: READS,
    },
  ]
  if (mayEdit(actor)) {
    tools.push({
      name: 'ginko_revert',
      description: 'Sets an entry back to its state after an earlier change (only the fields that changed since). This is a new change and ginko_undo can take it back. Look at ginko_version_at first.',
      inputSchema: object({ entry, change, propose: PROPOSE, request_id: REQUEST_ID }, ['entry', 'change']),
      annotations: WRITES,
    })
    if (foreign.length) {
      tools.push({
        name: 'ginko_translate',
        // Not every entry has a task that changes its main language (events have add and remove only; the creator rule
        // reaches only translate, revert and undo here), so the text promises no such path.
        description: `Writes translations of an entry into a foreign language (${foreign.join(', ')}). The main language ${main} changes only through a task that changes entries; where there is none, the person changes it in the platform. `
          + 'Only translatable text fields, each with the text in the target language. "confirm" names fields whose existing translation may stay although the main text changed.',
        inputSchema: object({
          entry,
          locale: { type: 'string', enum: foreign, description: 'Target language' },
          fields: { type: 'object', description: 'Field name → translated text, e.g. { "name": "Pumpkin soup" }' },
          confirm: { type: 'array', items: { type: 'string' }, description: 'Field names whose translation stays valid as it is' },
          publish: PUBLISH,
          propose: PROPOSE,
          request_id: REQUEST_ID,
        }, ['entry', 'locale']),
        annotations: WRITES,
      })
    }
  }
  const drafts = draftBricks(actor)
  if (drafts.length) {
    const lines = drafts.map((key) => {
      const def = schema.bricks[key]!
      const keys = Object.entries(def.fields).filter(([, f]) => f.type !== 'slug' && !f.retired).map(([k, f]) => `${k} (${labelOf(f.label, main, main)}${f.optional || f.default !== undefined ? '' : ', required'})`)
      return `${key} (${labelOf(def.label, main, main)}): ${keys.join(', ')}`
    })
    tools.push({
      name: 'ginko_draft',
      description: `Creates a new entry as a draft. A draft is not on the website; the person publishes it in the platform. ${READ_FIRST} `
        + `Values as in the tasks: texts in ${main} as plain text, money in whole currency units (19.90), lists as a list of objects. Fields per brick: ${lines.join('; ')}.`,
      inputSchema: object({ brick: { type: 'string', enum: drafts }, fields: { type: 'object', description: 'Field name → value' }, request_id: REQUEST_ID }, ['brick', 'fields']),
      annotations: ADDS,
    })
  }
  tools.push(
    {
      name: 'ginko_file_usage',
      description: 'Shows where a file (image or PDF) is used: entry, brick, label, paths, and whether an image lacks its description. '
        + 'A Markdown text names a file by its ID as $file.<ID>, e.g. ![Short description]($file.<ID>) for an image; never write a storage address.',
      inputSchema: object({ file: { type: 'string', description: 'ID of the file' } }, ['file']),
      annotations: READS,
    },
    {
      name: 'ginko_check_links',
      description: "Checks the links in the texts of the website: broken internal links and unsafe links. Returns entry, field, link and reason. Ginko does not know the files in the website's public folder; links to them are reported as unknown.",
      inputSchema: object({ brick: { type: 'string', description: 'Report only this brick' } }),
      annotations: READS,
    },
    {
      name: 'ginko_proposals',
      description: `Your own proposals with their state and reason (${PROPOSAL_STATUS.join(', ')}). Use it to tell the person what still waits for approval.`,
      inputSchema: object({ status: { type: 'string', enum: [...PROPOSAL_STATUS] } }),
      annotations: READS,
    },
  )
  return tools
}

// ---- Builder tools: owners and admins set up and fill a site, as they can in the Studio. ----

/** Thrown at the end of an import's dry run, so Convex rolls back every write; routes/mcp.ts turns it into the answer. */
export const DRY_RUN = 'DRY_RUN'

/** Items per ginko_import: one mutation writes them all or none. */
export const IMPORT_MAX = 50

/** Owners and admins write any field of any brick in the Studio; staff only run their tasks. */
export const isBuilder = (actor: Actor): boolean => actor.role !== 'staff'

export const BUILDER_TOOLS = new Set(['ginko_schema', 'ginko_write', 'ginko_create', 'ginko_import', 'ginko_upload'])

/** The tools for building and filling the site, for owners and admins only. */
export function builderTools(actor: Actor): ToolDef[] {
  if (!isBuilder(actor)) return []
  const schema = actor.site.schema as Schema
  const main = schema.locales[0]!
  const brick = { type: 'string', description: 'Key of the brick (from ginko_overview)' }
  const entry = { type: 'string', description: `${ENTRY_ID} Leave it out for a single brick.` }
  const fields = { type: 'object', description: 'Field name → value in the form ginko_schema describes' }
  const values = `Values as ginko_schema describes them: texts in ${main} as plain text or Markdown, money in whole currency units (19.90), `
    + 'dates as YYYY-MM-DD, references by entry id (<brick>/<name>), files by ID, lists as a list of objects (a list replaces the whole list).'
  return [
    {
      name: 'ginko_schema',
      description: 'The fields of every brick (or one) as JSON Schema, in the form ginko_write, ginko_create and ginko_import take them, '
        + 'with kind, label and route. Read it before you write.',
      inputSchema: object({ brick: { type: 'string', description: 'Only this brick' } }),
      annotations: READS,
    },
    {
      name: 'ginko_write',
      description: `Changes fields of an entry, or of a single brick, in the main language (${main}). Fields you leave out stay as they are; null removes an optional value. `
        + `${values} Foreign languages go through ginko_translate. The change waits unpublished until the person publishes it in the platform, unless publish is true; with from it starts on that day by itself.`,
      inputSchema: object({ brick, entry, fields, publish: PUBLISH, from: FROM, propose: PROPOSE, request_id: REQUEST_ID }, ['brick', 'fields']),
      annotations: WRITES,
    },
    {
      name: 'ginko_create',
      description: `Creates an entry in a collection. ${READ_FIRST} ${values} The address (slug) comes from the title. `
        + 'The entry is a draft unless publish is true.',
      inputSchema: object({
        brick, fields,
        publish: PUBLISH,
        propose: PROPOSE, request_id: REQUEST_ID,
      }, ['brick', 'fields']),
      annotations: ADDS,
    },
    {
      name: 'ginko_import',
      description: `Writes up to ${IMPORT_MAX} items in one step, all or nothing: an item with entry (or for a single brick) changes it like ginko_write, `
        + 'one without creates an entry like ginko_create. An error names the item and nothing is saved. dry_run: true checks every item with the real save and saves nothing.',
      inputSchema: object({
        items: {
          type: 'array', minItems: 1, maxItems: IMPORT_MAX,
          items: object({ brick, entry, fields, publish: PUBLISH }, ['brick', 'fields']),
        },
        dry_run: { type: 'boolean', description: 'true: check only, save nothing.' },
        request_id: REQUEST_ID,
      }, ['items']),
      annotations: WRITES,
    },
    {
      name: 'ginko_upload',
      description: 'Adds an image (JPEG, PNG, WebP) or a PDF to the files of the website. With url, Ginko fetches a public https address. '
        + 'Without url, the answer is a one-time upload address (10 minutes) and a curl command for a file on your computer. '
        + 'Use the file ID in an image field ({ "file": ID, "alt": "…" }) or in Markdown as ![Description]($file.<ID>). Images are processed for a few seconds.',
      inputSchema: object({
        url: { type: 'string', description: 'Public https address of the file' },
        name: { type: 'string', description: 'File name with extension, e.g. team.jpg' },
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
  ]
}

/**
 * The keys a mistyped name probably means, best first, at most three: same letters ignoring case and separators, a key
 * or label that contains the word (one that starts with it first), or a small edit distance. Empty when nothing is close.
 */
export function suggest(word: string, candidates: readonly { key: string; label: string }[]): string[] {
  const norm = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const w = norm(word)
  if (!w) return []
  const exact = candidates.find((c) => norm(c.key) === w || norm(c.label) === w)
  if (exact) return [exact.key]
  const starts = (c: { key: string; label: string }) => norm(c.key).startsWith(w) || norm(c.label).startsWith(w)
  const part = candidates.filter((c) => w.length >= 3 && (norm(c.key).includes(w) || w.includes(norm(c.key)) || norm(c.label).includes(w)))
  if (part.length) return [...part.filter(starts), ...part.filter((c) => !starts(c))].slice(0, 3).map((c) => c.key)
  let best: { key: string; d: number } | undefined
  for (const c of candidates) {
    const d = distance(w, norm(c.key))
    if (d <= Math.max(1, Math.floor(w.length / 3)) && (!best || d < best.d)) best = { key: c.key, d }
  }
  return best ? [best.key] : []
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]!
}

/** Tools that only read: the HTTP layer sends them to a query. */
export const READ_TOOLS = new Set(['ginko_search', 'ginko_version_at', 'ginko_file_usage', 'ginko_check_links', 'ginko_proposals', 'ginko_schema'])

// ---- Links ----

const MARKDOWN_LINK = /\]\(\s*<?([^)\s>]+)/g

/** The targets of the inline links in a Markdown text. */
export function linksIn(markdown: string): string[] {
  return [...markdown.matchAll(MARKDOWN_LINK)].map((m) => m[1]!)
}
