// Every `code` a record of `ginko check` can carry (cli/problems.ts). The codes of the catalog groups are their keys;
// the others are written where their message is made (ginko-content's reader, cli/candidate.ts, cli/check.ts) and
// listed here, so a test proves each record's code is known and the docs can list them.
import { coreCatalogs, MODEL_CLASSES } from '../core/index.ts'

/** The problems of a content file that have no catalog key (`@lupinum/ginko-content`). */
const CONTENT_CODES = [
  'bodyInFrontMatter', 'bodyWithoutField', 'changeDayCome', 'changeEnded', 'changeToCome', 'changesInCsv',
  'csvColumnNotWritable', 'csvNotBoolean', 'csvNotCollection', 'csvNotNumber', 'csvQuoteOpen', 'csvSlugColumnMissing',
  'csvSlugEmpty', 'draftNotTrue', 'draftWithPublishAt', 'emptyValue', 'entryInTwoFiles', 'fileMissing', 'focusDiffers', 'focusInTranslation', 'focusShape', 'iconsUnchecked',
  'imageFormatUnknown', 'imageMissing', 'imageOutsideContent', 'imagePathInvalid', 'imageShape', 'imageSrcInTranslation',
  'invalidEntryName', 'invalidJson', 'invalidYaml', 'mainLocaleSuffix', 'mainOnlyField', 'mainOnlyKey', 'markdownInChange',
  'markdownInDataFile', 'notAnObject', 'outdatedInMain', 'outdatedShape', 'outdatedUnknownText', 'periodMissing',
  'periodTaken', 'publishAtInvalid', 'publishAtToCome', 'publishedOnBeforePublishAt', 'publishedOnInFuture',
  'redirectFromInvalid', 'relativeImage', 'renamedKey', 'rowCountDiffers', 'rowNotInMain', 'rowSetShape', 'rowsShape',
  'slugTaken', 'translationInTwoFiles', 'translationWithoutMain', 'unknownDollarKey', 'unknownField', 'unknownLocale',
  'urlTaken',
] as const

/** What a release would refuse beyond the schema and the entries (cli/candidate.ts). */
const CANDIDATE_CODES = ['entryLimit', 'entryTooLarge', 'migrationFailed', 'migrationSetsSlug', 'migrationTargetMissing', 'migrationsConflict', 'singleTooLarge', 'siteStorageFull'] as const

/** The checks of `ginko check` itself (cli/check.ts, cli/index.ts, cli/content-links.ts). */
const CHECK_OWN_CODES = ['comparisonFailed', 'comparisonSkipped', 'contentPackageMissing', 'entrySize', 'featureNotInConfig', 'noCalendar', 'noMarks', 'seoImageMissing', 'versionDiffers'] as const

/** The keys of a catalog tree, dotted (`links.pathUnknown`). */
function keysOf(tree: object, prefix: string): string[] {
  return Object.entries(tree).flatMap(([key, value]) => typeof value === 'object' && value !== null ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`])
}

/** Catalog keys that name a problem: the issues, links, Markdown, component, file and schema-change messages, not their parts (`diff.fix.…`, `markdown.profile.…`). */
const catalogCodes = keysOf(coreCatalogs.en, '')
  .filter((key) => /^(issues|links|markdown|component|file|diff)\./.test(key) && !/^(diff\.fix|markdown\.profile)\./.test(key))

/** Every code of `ginko check`'s records. */
export const CHECK_CODES: readonly string[] = [
  ...MODEL_CLASSES.map((kind) => `model.${kind}`),
  ...catalogCodes,
  ...CONTENT_CODES.map((code) => `content.${code}`),
  ...CANDIDATE_CODES.map((code) => `candidate.${code}`),
  ...CHECK_OWN_CODES.map((code) => `check.${code}`),
]
