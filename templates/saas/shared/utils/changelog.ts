// Synced from templates/_features/changelog/shared/utils/changelog.ts by `pnpm templates sync`. Edit the source, not this copy.
import { plainText, type MarkdownTree } from '@lupinum/ginko'

// Pure helpers of the changelog feature's pages. The feed is the `feeds.changelog` line of ginko.config.ts; the anchor of
// a release (`#v4-6-0`) is its entry's name (useChangelog.ts).

/**
 * The summary of a release as one line of plain text: what its text says before the `<!-- more -->` line, for the
 * home page. '' when the text has no such line.
 */
export function releaseSummary(tree: MarkdownTree | null | undefined): string {
  return tree?.summary ? plainText(tree.summary).replace(/\s+/g, ' ') : ''
}
