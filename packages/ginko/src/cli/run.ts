// How every run of a Ginko CLI ends (docs: platform-and-cli "Output and exit codes"). stdout gets exactly
// one JSON line, `{"ok":true,…}` or `{"ok":false,"error":{"code","message"}}`; human text goes to stderr.
// The exit code tells a CI what to do next, so it is part of the contract.
import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CliError } from './model.ts'
import { createPlatform, discoverPlatform, PlatformError, type Discovery, type Platform } from './platform.ts'

/** The outside world of the CLI. main() takes it as a parameter so that tests can replace it. */
export interface CliDeps {
  env: NodeJS.ProcessEnv
  /** Runs git and returns its stdout. Rejects when git fails. */
  git: (args: string[]) => Promise<string>
  stdout: (text: string) => void
  log: (line: string) => void
  /** Network requests (platform, file downloads, local upload). Tests route it elsewhere. */
  fetch: (input: string, init?: RequestInit) => Promise<Response>
}

export function realDeps(): CliDeps {
  return {
    env: process.env,
    git: (args) => new Promise((done, fail) => {
      execFile('git', args, (error, stdout) => (error ? fail(error) : done(stdout)))
    }),
    stdout: (text) => { process.stdout.write(text) },
    log: (line) => { process.stderr.write(`${line}\n`) },
    fetch: (input, init) => fetch(input, init),
  }
}

/** 0 ok, 1 invalid or rejected (fix the code), 2 usage (fix the call), 3 unavailable (run again), 4 key not allowed. */
export type ExitCode = 0 | 1 | 2 | 3 | 4

/**
 * The `error.code` of a failure: the CLI's own code, the platform's code, or UNEXPECTED for any other error (a bug or
 * a local failure such as EACCES). Not INTERNAL: that is the platform's own 500, which exits 3, not 1.
 */
function codeOf(error: unknown): string {
  return error instanceof CliError || error instanceof PlatformError ? error.code : 'UNEXPECTED'
}

/** The exit code of a failure. Only these rules decide it; every other error is a rejection (1). */
export function exitCodeOf(error: unknown): ExitCode {
  const code = codeOf(error)
  if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') return 4
  if (code === 'USAGE') return 2
  // CHANGED_SINCE reaches here only after every retry; the platform wrote nothing, so the same commit may run again.
  if (code === 'UNAVAILABLE' || code === 'CHANGED_SINCE') return 3
  if (error instanceof PlatformError) {
    // A proxy or deployment protection in front of the platform answers 401/403 without Ginko's code: still access.
    if (error.status === 401 || error.status === 403) return 4
    if (error.status >= 500 || error.status === 408 || error.status === 429) return 3
  }
  return 1
}

/**
 * Runs one command and prints its one JSON line: the command's fields after `ok: true`, or the coded error.
 * Never throws; the result is the exit code.
 */
async function runCommand(deps: CliDeps, command: () => Promise<Record<string, unknown>>): Promise<ExitCode> {
  try {
    const fields = await command()
    deps.stdout(`${JSON.stringify({ ok: true, ...fields })}\n`)
    // A command that finished its work but found problems says so with `ok: false` among its fields: exit 1, summary kept.
    return fields.ok === false ? 1 : 0
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const code = codeOf(error)
    deps.log(error instanceof PlatformError ? `Error ${code}: ${message}` : message)
    deps.stdout(`${JSON.stringify({ ok: false, error: { code, message } })}\n`)
    return exitCodeOf(error)
  }
}

/** A parsed command line: `<command> [folder] [--config <file>] [--flag …]`. */
export interface Args {
  command?: string
  /** `--config`: the site's ginko.config.ts. Each CLI decides what its absence means. */
  config?: string
  /** `--site`: a site's slug on the platform; only commands with `site: true` accept it. */
  site?: string
  /** `--wait-timeout <seconds>`: longest wait for processed images; only commands with `waitTimeout: true` accept it. */
  waitTimeout?: number
  /** `--map`: the path of a command's map file; only commands with `map: true` accept it. */
  map?: string
  /** The one positional argument after the command: the folder of `export` and `import`. */
  folder?: string
  /** Every positional argument after the command, for a command that takes several (`pull menu events`). */
  names: string[]
  /** Boolean options such as `--offline`; each command says which it accepts. */
  flags: Set<string>
}

function parseArgs(argv: string[]): Args {
  const args: Args = { flags: new Set(), names: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--config' || arg.startsWith('--config=')) {
      // `--config` at the end and an empty `--config=` are the same mistake; config is then a non-empty path or absent.
      const value = arg === '--config' ? argv[++i] : arg.slice('--config='.length)
      if (!value) throw new CliError('--config needs a path.', 'USAGE')
      args.config = value
    } else if (arg === '--site' || arg.startsWith('--site=')) {
      const value = arg === '--site' ? argv[++i] : arg.slice('--site='.length)
      if (!value) throw new CliError('--site needs a site slug.', 'USAGE')
      args.site = value
    } else if (arg === '--wait-timeout' || arg.startsWith('--wait-timeout=')) {
      const value = arg === '--wait-timeout' ? argv[++i] : arg.slice('--wait-timeout='.length)
      const seconds = Number(value)
      if (!value || !Number.isFinite(seconds) || seconds < 0) throw new CliError('--wait-timeout needs a number of seconds.', 'USAGE')
      args.waitTimeout = seconds
    } else if (arg === '--map' || arg.startsWith('--map=')) {
      const value = arg === '--map' ? argv[++i] : arg.slice('--map='.length)
      if (!value) throw new CliError('--map needs a path.', 'USAGE')
      args.map = value
    } else if (arg.startsWith('-')) args.flags.add(arg)
    else if (args.command === undefined) args.command = arg
    else {
      if (args.folder === undefined) args.folder = arg
      args.names.push(arg)
    }
  }
  return args
}

export interface Command {
  /** Whether the command takes a folder as its positional argument. */
  folder?: 'optional' | 'required'
  /** Whether the command takes several positional arguments (`names`) instead of one folder. */
  names?: true
  /** Boolean options besides `--config`, such as `--offline`. */
  flags?: readonly string[]
  /** Whether the command takes `--site <slug>`. */
  site?: boolean
  /** Whether the command takes `--wait-timeout <seconds>`. */
  waitTimeout?: boolean
  /** Whether the command takes `--map <file>`. */
  map?: boolean
  run: (args: Args) => Promise<Record<string, unknown>>
}

export interface Cli {
  /** How a command is called, for messages: `ginko ` gives `ginko export`. */
  prefix: string
  usage: string
  /** Read only for `--version`. */
  version?: () => string
  commands: Record<string, Command>
}

/** `--help` and `--version` print plain text and exit 0; every other call is one command run with its JSON line. */
export async function runCli(argv: string[], deps: CliDeps, cli: Cli): Promise<ExitCode> {
  if (argv.includes('--help') || argv.includes('-h')) {
    deps.stdout(cli.usage)
    return 0
  }
  if (cli.version && argv.includes('--version')) {
    deps.stdout(`${cli.version()}\n`)
    return 0
  }
  return runCommand(deps, async () => {
    const args = parseArgs(argv)
    if (args.command === undefined) throw new CliError('No command given. Run it with --help to see the commands.', 'USAGE')
    const command = Object.hasOwn(cli.commands, args.command) ? cli.commands[args.command]! : undefined
    if (!command) throw new CliError(`Unknown command “${args.command}”. Run it with --help to see the commands.`, 'USAGE')
    const name = `${cli.prefix}${args.command}`
    // `--json` is accepted everywhere for symmetry with ginko-i18n; the output is JSON anyway.
    const flag = [...args.flags].find((f) => f !== '--json' && !command.flags?.includes(f))
    if (flag) throw new CliError(`Unknown option “${flag}” for ${name}.`, 'USAGE')
    if (args.site !== undefined && !command.site) throw new CliError(`Unknown option “--site” for ${name}.`, 'USAGE')
    if (args.waitTimeout !== undefined && !command.waitTimeout) throw new CliError(`Unknown option “--wait-timeout” for ${name}.`, 'USAGE')
    if (args.map !== undefined && !command.map) throw new CliError(`Unknown option “--map” for ${name}.`, 'USAGE')
    if (args.names.length > 1 && !command.names) throw new CliError(`Unexpected argument “${args.names[1]}”.`, 'USAGE')
    if (args.folder !== undefined && !command.folder && !command.names) throw new CliError(`Unexpected argument “${args.folder}” for ${name}.`, 'USAGE')
    if (args.folder === undefined && command.folder === 'required') throw new CliError(`${name} needs a folder: ${name} <folder>.`, 'USAGE')
    return command.run(args)
  })
}

/** The first set variable among these names; the error names the first one. */
export function env(deps: CliDeps, ...names: [string, ...string[]]): string {
  const value = names.map((name) => deps.env[name]).find(Boolean)
  if (!value) throw new CliError(`The environment variable ${names[0]} is missing.`, 'USAGE')
  return value
}

// One CI secret serves the site and the CLI: the site reads NUXT_PUBLIC_GINKO_PLATFORM, so the CLI accepts it too.
const PLATFORM_ENV = ['GINKO_PLATFORM', 'NUXT_PUBLIC_GINKO_PLATFORM'] as const

export interface ConnectedPlatform extends Platform {
  /** What the discovery document said (fetched once, on the first call). */
  discovery: () => Promise<Discovery>
}

/**
 * The hosted platform from GINKO_PLATFORM (or NUXT_PUBLIC_GINKO_PLATFORM) and GINKO_KEY. GINKO_PLATFORM may be the
 * Studio's address: the first call reads its discovery document once and talks to the backend it names.
 */
export function connectPlatform(deps: CliDeps): ConnectedPlatform {
  const url = env(deps, ...PLATFORM_ENV)
  const key = env(deps, 'GINKO_KEY')
  // Checks the address and the key before any request.
  createPlatform({ url, key, fetch: deps.fetch })
  let resolved: Promise<{ discovery: Discovery; platform: Platform }> | undefined
  const target = () => (resolved ??= discoverPlatform(url, deps.fetch).then((discovery) => ({ discovery, platform: createPlatform({ url: discovery.backend, key, fetch: deps.fetch }) })))
  return {
    state: async (site) => (await target()).platform.state(site),
    release: async (body) => (await target()).platform.release(body),
    exportSite: async (site) => (await target()).platform.exportSite(site),
    pull: async (site) => (await target()).platform.pull(site),
    push: async (site, items) => (await target()).platform.push(site, items),
    upload: async (site, name, mime, bytes) => (await target()).platform.upload(site, name, mime, bytes),
    uploadStatus: async (site, upload) => (await target()).platform.uploadStatus(site, upload),
    focus: async (site, upload, focus) => (await target()).platform.focus(site, upload, focus),
    discovery: async () => (await target()).discovery,
  }
}

/** True when the module at `url` is the started program (argv[1] is the bin link or the file), not an import of a test. */
export function isEntryPoint(url: string): boolean {
  return process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(url)
}
