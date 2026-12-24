#!/usr/bin/env node
// The `ginko` command: `ginko check | model | release | export | pull | migrate | diff | push | add | remove | update | connect`. Output and exit
// codes: run.ts.
// Reads GINKO_PLATFORM (or NUXT_PUBLIC_GINKO_PLATFORM), GINKO_KEY, GINKO_COMMIT (or GITHUB_SHA), GINKO_BRANCH and
// GINKO_REMOTE from the environment; it does not read .env files.
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { loadConfig, loadMigrations } from './config.ts'
import { siteModel } from './site-model.ts'
import { check, logConfigProblems } from './check.ts'
import { connect, realConnectIO, type ConnectIO } from './connect.ts'
import { exportSite, siteOfKey } from './export.ts'
import { addFeatures, listFeatures, removeFeature, updateFeature } from './feature-commands.ts'
import { featuresDir, readFeatures } from './features.ts'
import { defaultDir } from './model.ts'
import { CliError, ConfigLoadError } from './model.ts'
import type { Problem } from './problems.ts'
import { migrateFiles } from './migrate.ts'
import { pullBricks } from './pull-bricks.ts'
import { pushBricks } from './push-bricks.ts'
import { release } from './release.ts'
import { versionNote } from './platform.ts'
import { connectPlatform, env, isEntryPoint, realDeps, runCli, type Args, type CliDeps, type ConnectedPlatform, type ExitCode } from './run.ts'

const USAGE = `Usage: ginko <command> [--config <file>]

Commands:
  check [--offline]  Check ginko.config.ts and the links in content/, and for platform bricks the schema against
                     production. Writes nothing. Platform bricks need GINKO_PLATFORM and GINKO_KEY, unless --offline
                     skips the comparison with production.
  model [--json]     Show what the site is made of: the bricks with their home, address, fields, time rules and
                     tasks, the files that read each brick, and the address of each page. --json prints no text
                     and puts all of it as data in the JSON line. Writes nothing.
  release            Deploy the schema and content to production (CI). Needs GINKO_PLATFORM, GINKO_KEY and
                     GINKO_COMMIT (or GITHUB_SHA). Deploy the site only when it prints "deploy":true.
  export [folder]    Save the schema, entries and files from production to a new or empty folder
                     (default: ginko-export-<site>-<yyyy-mm-dd>). Needs GINKO_PLATFORM and GINKO_KEY.
  pull <brick…> | --all [--force] [--dry-run]
                     Write the Studio's entries of these bricks (--all: every brick that lives in the Studio) as files
                     under content/, their images under public/media/<brick>/, and a note of the pull in .ginko/ that
                     diff and push compare with. A file changed since the last pull is refused (listed, exit 1) unless
                     --force. --dry-run lists what it would write. Needs GINKO_PLATFORM and GINKO_KEY (scope pull) and
                     @lupinum/ginko-content.
  diff <brick…> | --all
                     List what the files of these bricks changed since the last pull (changed, new, removed and moved
                     entries, focus points), and what a push would refuse. Writes nothing. Exit 1 when something would
                     be refused. Needs GINKO_PLATFORM and GINKO_KEY (scope pull) and @lupinum/ginko-content.
  push <brick…> | --all [--yes] [--remove] [--propose]
                     Send what the files changed since the last pull to the Studio: only the changed values, new images
                     uploaded. Without --yes it lists what it would send and sends nothing. An entry the Studio changed
                     since the pull, or one with unpublished changes or an open proposal, is refused and stays as it is.
                     A missing file is refused unless --remove, which removes its entry (or its language) in the
                     Studio. --propose sends the changes as proposals that wait for a yes in the Studio (one per entry
                     and language); an entry that also changes its slug, its place, its old paths, its dated changes or
                     a focus point is refused. Exit 1 when something was refused. Needs GINKO_PLATFORM and GINKO_KEY
                     with the purpose “Publish, back up and write content” (scope push) and @lupinum/ginko-content.
  migrate [--dry-run]
                     Change the files under content/ as the files of migrations/ say: rename and remove keys (in every
                     language's file, in $changes and $outdated) and remove the files of a removed brick. Only what
                     ginko.config.ts still needs is changed, so a second run changes nothing. A CSV or JSON file that
                     needs a change is listed to change by hand (exit 1). Writes nothing unless the changed files read
                     without errors. --dry-run lists what it would change. Needs @lupinum/ginko-content.
  add [<feature…>] [--dry-run]
                     Add features to the site: their pages, components and texts, their lines in ginko.config.ts, the
                     packages they need, and a note in ginko.features.json. A feature another one needs comes first. A
                     site file where a feature file goes is never overwritten (nothing is written, exit 1). Without a
                     name, the features. --dry-run lists what it would write.
  remove [<feature>] [--dry-run]
                     Take a feature out: the files and config lines of the note that did not change since add, and the
                     packages add wrote. A file that changed is kept and listed: it is the site's own now. A config
                     line that changed, or a change the site needs before it loads, is listed for you (exit 1). A
                     feature of the template (ui, site, docs) is refused. Without a name, the features of the note.
  update [<feature>] [--merged]
                     Show what changed in a feature since it was added: per file the change of the feature, and what
                     you changed too. Writes nothing. --merged notes the installed version and the feature's config
                     lines that are in ginko.config.ts, so update and remove work from them. Without a name, the
                     features of the note.
  connect <address>  Get a publishing key for this website folder from the Studio at <address>: confirm the code it
                     shows on the page of the Studio, then it stores the key as the GitHub secret GINKO_KEY (with gh, after
                     a yes) or shows it once. Writes no file.

Options:
  --config <file>    Path to ginko.config.ts (default: ./ginko.config.ts)
  -h, --help         Show this help
  --version          Show the version

GINKO_PLATFORM is the Studio's address; the backend's own address (https://<deployment>.convex.site) works too.
Every run prints one JSON line on stdout. Exit codes: 0 ok, 1 invalid or rejected, 2 usage,
3 platform unavailable (run again), 4 key not allowed.
`

/** The version of this package; dist/cli/index.mjs and src/cli/index.ts both sit two folders below package.json. */
function version(): string {
  return (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version
}

// GITHUB_SHA is the GitHub name; GINKO_COMMIT works on any CI host.
const COMMIT_ENV = ['GINKO_COMMIT', 'GITHUB_SHA'] as const

/** Head commit of the release branch on the remote (SPEC 5.1 step 1): GINKO_BRANCH on GINKO_REMOTE, default origin/main. */
async function branchHead(deps: CliDeps): Promise<string> {
  const remote = deps.env.GINKO_REMOTE || 'origin'
  const branch = deps.env.GINKO_BRANCH || 'main'
  let stdout: string
  try {
    stdout = await deps.git(['ls-remote', remote, `refs/heads/${branch}`])
  } catch {
    throw new CliError(`Could not read ${remote}/${branch} (git ls-remote ${remote} refs/heads/${branch}).`, 'UNAVAILABLE')
  }
  const sha = stdout.trim().split(/\s+/)[0]
  if (!sha) throw new CliError(`The branch ${branch} does not exist on ${remote}. Set GINKO_BRANCH and GINKO_REMOTE.`, 'USAGE')
  return sha
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** The version note (versionNote) on stderr, and for the JSON line's `warnings`. Uses the run's one discovery call. */
async function versionWarnings(platform: ConnectedPlatform, deps: CliDeps): Promise<string[]> {
  const note = versionNote((await platform.discovery()).version, version())
  if (!note) return []
  deps.log(note)
  return [note]
}

export function main(argv: string[], deps: CliDeps = realDeps(), io: ConnectIO = realConnectIO()): Promise<ExitCode> {
  const configPathOf = (args: Args) => resolve(args.config ?? 'ginko.config.ts')

  /** `diff` and `push`: one plan from the files, the note and one GET /pull (push-bricks.ts). */
  async function pushCommand(args: Args, mode: 'diff' | 'plan' | 'send') {
    const all = args.flags.has('--all')
    if (all && args.names.length) throw new CliError('Name the bricks or use --all, not both.', 'USAGE')
    const configPath = configPathOf(args)
    const config = await loadConfig(configPath)
    let content: typeof import('@lupinum/ginko-content')
    try {
      content = await import('@lupinum/ginko-content')
    } catch {
      throw new CliError(`ginko ${mode === 'diff' ? 'diff' : 'push'} reads files with @lupinum/ginko-content: install it (npm install -D @lupinum/ginko-content).`, 'USAGE')
    }
    const platform = connectPlatform(deps)
    const site = siteOfKey(env(deps, 'GINKO_KEY'))
    return pushBricks({
      config, root: dirname(configPath), site, bricks: all ? 'all' : args.names, mode, remove: args.flags.has('--remove'), propose: args.flags.has('--propose'), log: deps.log, content,
      platform: {
        pull: () => platform.pull(site),
        push: (items) => platform.push(site, items),
        upload: (name, mime, bytes) => platform.upload(site, name, mime, bytes),
        uploadStatus: (upload) => platform.uploadStatus(site, upload),
        focus: (upload, focus) => platform.focus(site, upload, focus),
      },
    })
  }

  /** What add, remove and update need of the site: its folder, its locales and the features of this package. */
  async function featureSite(args: Args) {
    const configPath = configPathOf(args)
    const config = await loadConfig(configPath)
    const dir = featuresDir()
    return { root: dirname(configPath), configPath, locales: config.locales, features: readFeatures(dir), featuresDir: dir, version: version(), log: deps.log }
  }

  return runCli(argv, deps, {
    prefix: 'ginko ',
    usage: USAGE,
    version,
    commands: {
      check: {
        flags: ['--offline'],
        async run(args) {
          const configPath = configPathOf(args)
          const root = dirname(configPath)
          const configFile = relative(root, configPath).split(sep).join('/')
          // Every message is also a record in the JSON line (cli/problems.ts), on success and on failure.
          const problems: Problem[] = []
          const found = () => new CliError('ginko check found problems. Each one is listed on stderr.', 'INVALID', { problems })
          let config
          try {
            config = await loadConfig(configPath)
          } catch (error) {
            // defineSite refused the config: nothing else can be checked without it, but each problem is a record.
            if (!(error instanceof ConfigLoadError)) throw error
            logConfigProblems(error.problems, configFile, deps.log, problems)
            throw found()
          }
          // A site whose bricks all come from files has no platform to compare with; --offline skips the comparison.
          const offline = args.flags.has('--offline')
          const platformBricks = Object.values(config.bricks).some((b) => b.source !== 'files')
          const compared = platformBricks && !offline
          // Set only when check reached the comparison (it connects after the local checks passed).
          const connected: ConnectedPlatform[] = []
          let migrations
          try {
            migrations = await loadMigrations(configPath)
          } catch (error) {
            if (!(error instanceof ConfigLoadError)) throw error
            logConfigProblems(error.problems, 'migrations/', deps.log, problems)
            throw found()
          }
          const ok = await check({
            config,
            migrations,
            connect: compared ? () => { connected.push(connectPlatform(deps)); return connected[0]! } : undefined,
            root,
            configFile,
            fetch: deps.fetch,
            log: deps.log,
            problems,
          })
          if (platformBricks && offline) {
            const message = 'Skipped the comparison with production (--offline).'
            deps.log(message)
            problems.push({ code: 'check.comparisonSkipped', severity: 'note', message })
          }
          const warnings = connected[0] ? await versionWarnings(connected[0], deps) : []
          for (const message of warnings) problems.push({ code: 'check.versionDiffers', severity: 'note', message })
          if (!ok) throw found()
          return { compared, ...(warnings.length ? { warnings } : {}), problems }
        },
      },
      // The text for a person on stderr and a short summary line; --json: no text, the whole model in the JSON line.
      model: {
        async run(args) {
          const configPath = configPathOf(args)
          const { model, text } = await siteModel(dirname(configPath), await loadConfig(configPath))
          if (args.flags.has('--json')) return { ...model }
          deps.log(text.trimEnd())
          return { site: model.site, bricks: Object.keys(model.bricks).length, pages: model.pages.length }
        },
      },
      release: {
        async run(args) {
          // SPEC 5.1 step 1 comes first: a superseded run needs neither the config nor the platform credentials.
          const commit = env(deps, ...COMMIT_ENV)
          if ((await branchHead(deps)) !== commit) return { deploy: false, reason: 'superseded' }
          const configPath = configPathOf(args)
          const config = await loadConfig(configPath)
          const migrations = await loadMigrations(configPath)
          const platform = connectPlatform(deps)
          // Before the release: when an older platform rejects it, the sentence is already on stderr.
          const warnings = await versionWarnings(platform, deps)
          const result = await release({ config, migrations, commit, platform, branchHead: () => branchHead(deps), sleep, log: deps.log })
          return { ...result, ...(warnings.length ? { warnings } : {}) }
        },
      },
      // Works on the hosted content only, so it needs no config.
      export: {
        folder: 'optional',
        async run(args) {
          const platform = connectPlatform(deps)
          const site = siteOfKey(env(deps, 'GINKO_KEY'))
          return exportSite({ platform, site, dir: args.folder ?? defaultDir(site, new Date()), fetch: deps.fetch, log: deps.log })
        },
      },
      pull: {
        names: true,
        flags: ['--all', '--force', '--dry-run'],
        async run(args) {
          const all = args.flags.has('--all')
          if (all && args.names.length) throw new CliError('Name the bricks or use --all, not both.', 'USAGE')
          const configPath = configPathOf(args)
          const config = await loadConfig(configPath)
          let content: typeof import('@lupinum/ginko-content')
          try {
            content = await import('@lupinum/ginko-content')
          } catch {
            throw new CliError('ginko pull writes files with @lupinum/ginko-content: install it (npm install -D @lupinum/ginko-content).', 'USAGE')
          }
          const platform = connectPlatform(deps)
          const site = siteOfKey(env(deps, 'GINKO_KEY'))
          return pullBricks({
            config, root: dirname(configPath), site, pull: () => platform.pull(site), bricks: all ? 'all' : args.names,
            force: args.flags.has('--force'), dryRun: args.flags.has('--dry-run'), fetch: deps.fetch, log: deps.log, content,
          })
        },
      },
      migrate: {
        flags: ['--dry-run'],
        async run(args) {
          const configPath = configPathOf(args)
          const config = await loadConfig(configPath)
          let content: typeof import('@lupinum/ginko-content')
          try {
            content = await import('@lupinum/ginko-content')
          } catch {
            throw new CliError('ginko migrate writes files with @lupinum/ginko-content: install it (npm install -D @lupinum/ginko-content).', 'USAGE')
          }
          return migrateFiles({ config, migrations: await loadMigrations(configPath), root: dirname(configPath), dryRun: args.flags.has('--dry-run'), log: deps.log, content })
        },
      },
      diff: { names: true, flags: ['--all'], run: (args) => pushCommand(args, 'diff') },
      push: { names: true, flags: ['--all', '--yes', '--remove', '--propose'], run: (args) => pushCommand(args, args.flags.has('--yes') ? 'send' : 'plan') },
      // Features (spec 5.10): without a name, a list. They write inside the repository only, so none takes --yes.
      add: {
        names: true,
        flags: ['--dry-run'],
        async run(args) {
          const site = await featureSite(args)
          return args.names.length ? addFeatures({ ...site, names: args.names, dryRun: args.flags.has('--dry-run') }) : listFeatures(site, 'add')
        },
      },
      remove: {
        folder: 'optional',
        flags: ['--dry-run'],
        async run(args) {
          const site = await featureSite(args)
          return args.folder ? removeFeature({ ...site, name: args.folder, dryRun: args.flags.has('--dry-run') }) : listFeatures(site, 'noted')
        },
      },
      update: {
        folder: 'optional',
        flags: ['--merged'],
        async run(args) {
          const site = await featureSite(args)
          if (!args.folder && args.flags.has('--merged')) throw new CliError('Name the feature you merged: ginko update <feature> --merged.', 'USAGE')
          return args.folder ? updateFeature({ ...site, name: args.folder, merged: args.flags.has('--merged') }) : listFeatures(site, 'noted')
        },
      },
      // The positional argument is the Studio's address, not a folder.
      connect: {
        folder: 'optional',
        run: (args) => connect({ address: args.folder, configPath: args.config && resolve(args.config), deps, io }),
      },
    },
  })
}

if (isEntryPoint(import.meta.url)) {
  void main(process.argv.slice(2)).then((code) => { process.exitCode = code })
}
