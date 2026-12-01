#!/usr/bin/env node
// The `ginko` command: `ginko check | release | export | files-export | prepare-import | pull | diff | push | connect`. Output and exit
// codes: run.ts.
// Reads GINKO_PLATFORM (or NUXT_PUBLIC_GINKO_PLATFORM), GINKO_KEY, GINKO_COMMIT (or GITHUB_SHA), GINKO_BRANCH and
// GINKO_REMOTE from the environment; it does not read .env files.
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { loadConfig } from './config.ts'
import { check } from './check.ts'
import { connect, realConnectIO, type ConnectIO } from './connect.ts'
import { exportSite, siteOfKey } from './export.ts'
import { filesExport } from './files-export.ts'
import { defaultDir } from './model.ts'
import { CliError } from './model.ts'
import { prepareImport } from './prepare-import.ts'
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
  push <brick…> | --all [--yes] [--remove]
                     Send what the files changed since the last pull to the Studio: only the changed values, new images
                     uploaded. Without --yes it lists what it would send and sends nothing. An entry the Studio changed
                     since the pull, or one with unpublished changes or an open proposal, is refused and stays as it is.
                     A missing file is refused unless --remove, which removes its entry (or its language) in the
                     Studio. Exit 1 when something was refused. Needs GINKO_PLATFORM and GINKO_KEY with the purpose
                     “Publish, back up and write content” (scope push) and @lupinum/ginko-content.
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
      config, root: dirname(configPath), site, bricks: all ? 'all' : args.names, mode, remove: args.flags.has('--remove'), log: deps.log, content,
      platform: {
        pull: () => platform.pull(site),
        push: (items) => platform.push(site, items),
        upload: (name, mime, bytes) => platform.upload(site, name, mime, bytes),
        uploadStatus: (upload) => platform.uploadStatus(site, upload),
        focus: (upload, focus) => platform.focus(site, upload, focus),
      },
    })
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
          const config = await loadConfig(configPath)
          // A site whose bricks all come from files has no platform to compare with; --offline skips the comparison.
          const offline = args.flags.has('--offline')
          const platformBricks = Object.values(config.bricks).some((b) => b.source !== 'files')
          const compared = platformBricks && !offline
          // Set only when check reached the comparison (it connects after the local checks passed).
          const connected: ConnectedPlatform[] = []
          const ok = await check({
            config,
            connect: compared ? () => { connected.push(connectPlatform(deps)); return connected[0]! } : undefined,
            root: dirname(configPath),
            fetch: deps.fetch,
            log: deps.log,
          })
          if (platformBricks && offline) deps.log('Skipped the comparison with production (--offline).')
          const warnings = connected[0] ? await versionWarnings(connected[0], deps) : []
          if (!ok) throw new CliError('ginko check found problems. Each one is listed on stderr.')
          return { compared, ...(warnings.length ? { warnings } : {}) }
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
      diff: { names: true, flags: ['--all'], run: (args) => pushCommand(args, 'diff') },
      push: { names: true, flags: ['--all', '--yes', '--remove'], run: (args) => pushCommand(args, args.flags.has('--yes') ? 'send' : 'plan') },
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
