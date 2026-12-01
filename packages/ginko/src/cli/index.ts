#!/usr/bin/env node
// The `ginko` command: `ginko check | release | export | files-export | prepare-import | connect`. Output and exit
// codes: run.ts.
// Reads GINKO_PLATFORM (or NUXT_PUBLIC_GINKO_PLATFORM), GINKO_KEY, GINKO_COMMIT (or GITHUB_SHA), GINKO_BRANCH and
// GINKO_REMOTE from the environment; it does not read .env files.
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { loadConfig } from './config.ts'
import { siteModel } from './site-model.ts'
import { check, logConfigProblems } from './check.ts'
import { connect, realConnectIO, type ConnectIO } from './connect.ts'
import { exportSite, siteOfKey } from './export.ts'
import { filesExport } from './files-export.ts'
import { defaultDir } from './model.ts'
import { CliError, ConfigLoadError } from './model.ts'
import type { Problem } from './problems.ts'
import { prepareImport } from './prepare-import.ts'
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
  files-export [folder]
                     Save the schema and the content/ files (with the images they use) to a new or empty folder in
                     the export format (default: ginko-export-<site>-files). Writes nothing else. Load it into a
                     site of your platform with \`ginko-platform import\`, in the platform project.
  prepare-import <folder> --map <map.json>
                     Turn a folder in the export format, filled from an old site, into one that
                     \`ginko-platform import\` can load: downloads images into files/, renames Markdown components, writes redirects.json. Rewrites
                     export.json (backup: export.json.bak); a second run changes nothing. Needs --config for
                     redirects to entries and for the list of unknown components. Exit 1 when an image failed.
  connect <address>  Get a publishing key for this website folder from the Studio at <address>: confirm the code it
                     shows on the page of the Studio, then it stores the key as the GitHub secret GINKO_KEY (with gh, after
                     a yes) or shows it once. Writes no file.

Options:
  --map <file>       JSON map for prepare-import (all keys optional): { "images": { "folder" },
                     "components": { "<old tag>": "<new tag>" }, "redirects": { "<old path>": "<brick>/<id>" } }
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
          const ok = await check({
            config,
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
          const config = await loadConfig(configPathOf(args))
          const platform = connectPlatform(deps)
          // Before the release: when an older platform rejects it, the sentence is already on stderr.
          const warnings = await versionWarnings(platform, deps)
          const result = await release({ config, commit, platform, branchHead: () => branchHead(deps), sleep, log: deps.log })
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
      'files-export': {
        folder: 'optional',
        run: (args) => filesExport({ config: configPathOf(args), ...(args.folder ? { dir: args.folder } : {}), log: deps.log }),
      },
      'prepare-import': {
        folder: 'required',
        map: true,
        async run(args) {
          if (!args.map) throw new CliError('prepare-import needs a map file: ginko prepare-import <folder> --map <map.json>.', 'USAGE')
          let map: unknown
          try {
            map = JSON.parse(await readFile(args.map, 'utf8'))
          } catch {
            throw new CliError(`The map file “${args.map}” could not be read as JSON.`, 'USAGE')
          }
          // The config is optional here: it is needed only for redirects to entries and for the unknown-tag list.
          const path = configPathOf(args)
          const config = args.config !== undefined || existsSync(path) ? await loadConfig(path) : undefined
          return prepareImport({ dir: args.folder!, map, config, fetch: deps.fetch, log: deps.log })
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
