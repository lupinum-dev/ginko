import { describe, expect, it } from 'vitest'
import { siteVersion } from '../check-older-site.ts'

// Wrong behaviour caught: the check runs the version the platform itself has, or 0.18, which no promise covers, and
// stays green (or red) for the wrong reason.
describe('siteVersion', () => {
  it.each([
    ['the next minor serves the newest patch of the one before', ['0.18.4', '0.19.2', '0.19.10'], '0.20.0', '0.19.10'],
    ['a patch still serves the minor before its own', ['0.19.2', '0.20.0', '0.20.1'], '0.20.2', '0.19.2'],
    ['0.19 is the first: no 0.18 site', ['0.18.4', '0.19.2'], '0.19.3', '0.19.2'],
    ['1.0 serves the last minor before it', ['0.24.0', '0.25.1'], '1.0.0', '0.25.1'],
    ['a prerelease is not a published version', ['0.19.2', '0.20.0-beta.1'], '0.21.0', '0.19.2'],
  ])('%s', (_name, published, next, expected) => {
    expect(siteVersion(published, next)).toBe(expected)
  })
})
