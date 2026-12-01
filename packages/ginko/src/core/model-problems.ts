// The problems of a site config and its schema with their kind (V2 5.11): `checkSite`, `checkSchema` and
// `defineSite` write each message with one of ten class codes, so `ginko check` gives every record a code without a
// key per message. The messages stay English strings at the place they are made (D181).

/** The classes of model problems; the code is `model.<class>`. */
export const MODEL_CLASSES = ['unknownKey', 'unknownName', 'invalidValue', 'invalidShape', 'missing', 'duplicate', 'notAllowedHere', 'limit', 'oldForm', 'reserved'] as const

export type ModelClass = typeof MODEL_CLASSES[number]

/** A config or schema problem: its code (`model.<class>`, or the catalog key of a message that has one) and its text. */
export type ModelCode = `model.${ModelClass}`

export interface ModelProblem {
  /** `model.<class>`, or the catalog key (`component.…`) of a message that has one. */
  code: string
  message: string
}

/** A model problem of class `kind`. */
export const mp = (kind: ModelClass, message: string): ModelProblem => ({ code: `model.${kind}`, message })

/** The texts of model problems, for callers that print or compare them. */
export const messagesOf = (problems: readonly ModelProblem[]): string[] => problems.map((p) => p.message)
