// AGENTS.md of a new site: the one source for the plain starter, the presets and every template (S4b). What an agent
// needs before it changes the site: where the guide is, the commands as this site's package manager runs them, where
// things are, and the rules. The feature commands appear only in a site with ginko.features.json (a template site:
// `ginko add` needs its design base). The platform lines are in every site: any site can move a brick to the Studio
// later, and AGENTS.md is written once.

/** How the package manager that created the site runs a script and a package bin. */
function runners(pm) {
  if (pm === 'pnpm') return { run: 'pnpm', exec: 'pnpm ginko', install: 'pnpm install' }
  if (pm === 'yarn') return { run: 'yarn', exec: 'yarn ginko', install: 'yarn install' }
  if (pm === 'bun') return { run: 'bun run', exec: 'bunx ginko', install: 'bun install' }
  return { run: 'npm run', exec: 'npx ginko', install: 'npm install' }
}

/**
 * @param {{ site: string, pm: string, features: boolean, i18n: boolean }} options
 * @returns {string}
 */
export function agentsText({ site, pm, features, i18n }) {
  const { run, exec, install } = runners(pm)
  const lines = [
    `# ${site}`,
    '',
    'This is a Ginko site: a Nuxt app whose content model is in `ginko.config.ts`.',
    '',
    '## Read first',
    '',
    '- The guide for the installed version: `node_modules/@lupinum/ginko/guide/index.md`. Read it before you change the model or a page.',
    `- \`${exec} model\` shows every brick, field, page and address of this site. \`--json\` puts all of it as data in its JSON line.`,
    '',
    '## Commands',
    '',
    `- \`${install}\` installs the packages; \`${run} dev\` starts the site; \`${run} build\` builds it.`,
    `- \`${exec} check\` checks the model, the content, the addresses and the links. Run it after every change. It prints one JSON line on stdout with one record per problem (code, file, message, and the fix where there is one); exit 0 means no error.`,
    ...(features
      ? [`- \`${exec} add <feature>\` adds a feature (pages, components, texts, its lines in \`ginko.config.ts\`); \`${exec} remove <feature>\` takes it out; \`${exec} update <feature>\` shows what a newer version changed in it. \`${exec} add\` alone lists the features. Do what its “Left for you” lines say; with exit 1 the site does not load or build until you have.`]
      : []),
    `- \`${exec} migrate\` changes the files under \`content/\` as the files in \`migrations/\` say (a field's new name, a removed field or brick). \`--dry-run\` lists what it would change.`,
    `- When a brick is in \`studio.bricks\`, it lives in the Studio, where the owner edits it. \`${exec} pull\`, \`diff\` and \`push\` move its entries between this repository and the Studio. Read “On a platform site” in the guide first.`,
    '',
    '## Where things are',
    '',
    '- `ginko.config.ts`: the bricks (the content types), the pages and their addresses, the languages.',
    '- `content/`: the entries as Markdown and YAML files, a folder for each collection and a file for each single brick.',
    '- `migrations/` (beside `ginko.config.ts`, made with its first file): one file for each change that renames or removes stored fields. “Change the model” in the guide shows how to write one.',
    `- \`app/pages\`, \`app/components\`: the design.${features ? ' `ginko.features.json` lists the files and config lines each feature brought.' : ''}`,
    ...(i18n ? ['- `i18n/`: the interface texts, one file per language.'] : []),
    '',
    '## Rules',
    '',
    '- Import from `@lupinum/ginko`, never from `@lupinum/ginko/internal`.',
    '- Do not edit `.ginko/`, `.nuxt/` or `.output/`.',
    '- Do not push, release or change the Studio without the owner\'s yes.',
    '- Change a field\'s name or remove a field with a file in `migrations/`, never by hand in the content.',
    '- Fix the cause that a message of `ginko check` names; do not switch a check off.',
  ]
  return `${lines.join('\n')}\n`
}
