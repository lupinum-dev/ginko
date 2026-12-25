import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Checks `code` against the runtime types, with `keys` generated messages beside the ones the code uses. */
function check(code: string, keys: number) {
  const messages = Array.from({ length: keys }, (_, i) => `'page${i % 40}.text${i}': ${i % 2 ? `{ 'name${i}': string | number }` : '{}'}`)
  const file = at('./types.virtual.ts')
  const source = `import type { TypedTranslator } from '../src/runtime/types'
declare global { interface GinkoI18nMessages {
  'nav.home': {}
  'home.cart': { count: number }
  ${messages.join('\n  ')}
} }
export function calls(t: TypedTranslator['t'], home: TypedTranslator<'home'>['t']) {
${code}
}`
  const options: ts.CompilerOptions = {
    strict: true, noEmit: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true, paths: { '@lupinum/ginko-i18n/core': [at('../src/core/index.ts')] },
  }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile
  host.getSourceFile = (name, ...rest) => (name === file ? ts.createSourceFile(name, source, ts.ScriptTarget.ESNext, true) : read(name, ...rest))
  const program = ts.createProgram([file], options, host)
  const errors = ts.getPreEmitDiagnostics(program).map((d) => {
    const line = d.file?.fileName === file ? source.slice(0, d.start).split('\n').length : 0
    return line ? source.split('\n')[line - 1]!.trim() : `${d.file?.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
  })
  return { errors, types: program.getTypeCount() }
}

test('a wrong key and wrong parameters fail the type check, right ones pass', () => {
  const wrong = [
    `t('nav.nope')`,
    `t('home.cart')`,
    `t('home.cart', { amount: 2 })`,
    `t('home.cart', { count: '3' })`,
    `home('home.cart', { count: 2 })`,
    `home('cart')`,
  ]
  const right = [`t('nav.home')`, `t('nav.home', { anything: 1 })`, `t('home.cart', { count: 2 })`, `t('home.cart', { count: 2, more: 'x' })`, `home('cart', { count: 2 })`]
  expect(check([...right, ...wrong].join('\n'), 0).errors).toEqual(wrong)
})

// Wrong behaviour caught: TypeScript works out the parameters of `t` for all keys at once, in time that grows with the
// square of the keys. In the Studio (1,650 keys) that took minutes and 3 GB per type check. The compiler's type count is
// the same on every machine, unlike time: 10 types per key now (the messages themselves), 20 with that fault.
test('the types of `t` are not worked out for every key', () => {
  const perKey = (check('', 600).types - check('', 200).types) / 400
  expect(perKey).toBeLessThan(15)
})
