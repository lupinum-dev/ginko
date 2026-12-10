// A mail is a list of parts. Its text and its HTML part are both made from that list here, so the two always say the
// same; the words come from the i18n catalogs. The HTML is one small frame in Ginko's look (the Studio's sign-in page on
// a phone: paper ground, white card, gold leaf, ink button), written for mail programs: tables, inline styles, system
// fonts, and a dark variant for the programs that honour `prefers-color-scheme`. Programs that drop the <style> block
// (or the SVG leaf, as Gmail does) still get a readable light mail.

/** One part of a mail, in the order the reader sees it. */
export type MailPart =
  /** The greeting ("Hallo,"): its own paragraph, never the preheader. */
  | { hello: string }
  /** Paragraphs: a blank line starts a new one, a single line break stays. Web addresses become links in the HTML. */
  | { text: string }
  /** A sign-in code: large, spaced and easy to select in the HTML; `label: code` in the text. */
  | { code: string; label: string }
  /** The one action of the mail: a button in the HTML, `label: url` in the text. */
  | { button: string; url: string }
  /** A small note at the end: how long something is valid, why the mail came, how to stop it. */
  | { note: string }

export interface MailContent {
  subject: string
  /** The reader's language, for the HTML `lang`. */
  locale: string
  parts: MailPart[]
}

/** The text part: the parts separated by a blank line. */
export function mailText(parts: MailPart[]): string {
  return `${parts.map((part) =>
    'hello' in part ? part.hello
      : 'text' in part ? part.text
      : 'code' in part ? `${part.label}: ${part.code}`
      : 'button' in part ? `${part.button}: ${part.url}`
      : part.note,
  ).join('\n\n')}\n`
}

/**
 * The preheader, the line an inbox shows after the subject: the first paragraph of the first `text` part. Without it,
 * the inbox would show "Ginko" (the wordmark) and the greeting.
 */
function preheaderOf(parts: MailPart[]): string {
  const first = parts.find((part) => 'text' in part)
  return first && 'text' in first ? first.text.split(/\n{2,}/)[0]!.replace(/\s*\n\s*/g, ' ') : ''
}

// The Studio's brand tokens (packages/ginko-studio/app/assets/css/tailwind.css), light and dark.
const LIGHT = { paper: '#f6f3ea', card: '#ffffff', ink: '#17211c', muted: '#5f6962', box: '#f1f3f0', border: '#e2e6e1', button: '#10231c', buttonText: '#f6f3ea', link: '#17563f' }
const DARK = { paper: '#101311', card: '#141816', ink: '#e9ece9', muted: '#a2aaa5', box: '#1e2320', border: '#2a302c', button: '#f6f3ea', buttonText: '#10231c', link: '#9fdcc2' }
const GOLD = '#f2b82e'
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Escaped text with its web addresses as links; a closing bracket or punctuation after an address is not part of it. */
function rich(value: string): string {
  return value.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]”»'])/).map((piece, i) =>
    i % 2 ? `<a href="${escape(piece)}" class="g-link" style="color:${LIGHT.link};text-decoration:underline">${escape(piece)}</a>` : escape(piece),
  ).join('').replace(/\n/g, '<br>')
}

const paragraph = (html: string, size: number, line: number, color: string, cls: string, weight = 400) =>
  `<p class="${cls}" style="margin:0;font-family:${FONT};font-size:${size}px;line-height:${line}px;font-weight:${weight};color:${color}">${html}</p>`

/** One part's HTML and the space above it (none above the first part). */
function partHtml(part: MailPart): { html: string; space: number } {
  if ('hello' in part) return { html: paragraph(rich(part.hello), 16, 24, LIGHT.ink, 'g-ink'), space: 16 }
  if ('text' in part) {
    return { html: part.text.split(/\n{2,}/).map((p) => paragraph(rich(p), 16, 24, LIGHT.ink, 'g-ink')).join(`<div style="height:16px;line-height:16px">&#8202;</div>`), space: 16 }
  }
  if ('note' in part) return { html: paragraph(rich(part.note), 14, 20, LIGHT.muted, 'g-muted'), space: 24 }
  if ('code' in part) {
    // Letter spacing spaces the digits out without putting spaces into the text, so a copied code is the code. The
    // left padding matches the spacing the last digit carries, so the code sits in the middle.
    return {
      html: paragraph(escape(part.label), 18, 24, LIGHT.ink, 'g-ink', 600)
        + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px"><tr>`
        + `<td class="g-box" align="center" bgcolor="${LIGHT.box}" style="background-color:${LIGHT.box};border-radius:12px;padding:16px 8px 16px 18px;font-family:${FONT};font-size:36px;line-height:44px;font-weight:700;letter-spacing:10px;font-variant-numeric:tabular-nums;color:${LIGHT.ink};-webkit-user-select:all;user-select:all">`
        + `<span class="g-ink" style="color:${LIGHT.ink}">${escape(part.code)}</span></td></tr></table>`,
      space: 16,
    }
  }
  // A full-width button, as on the Studio's sign-in page: an easy target for a thumb.
  return {
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>`
      + `<td class="g-button" align="center" bgcolor="${LIGHT.button}" style="background-color:${LIGHT.button};border-radius:10px">`
      + `<a href="${escape(part.url)}" class="g-button-text" style="display:block;padding:13px 20px;font-family:${FONT};font-size:16px;line-height:22px;font-weight:600;color:${LIGHT.buttonText};text-decoration:none;border-radius:10px">${escape(part.button)}</a>`
      + `</td></tr></table>`,
    space: 24,
  }
}

/** The Ginko leaf (packages/ginko-studio GinkoMark.vue) in gold. Gmail drops SVG; the wordmark beside it stays. */
const LEAF = `<svg width="24" height="24" viewBox="-5 0 100 100" aria-hidden="true" style="vertical-align:-5px;margin-right:6px"><g transform="rotate(-32 50 54)" fill="${GOLD}" stroke="${GOLD}" stroke-linejoin="round" stroke-linecap="round"><path d="M50 68C48 61 27 58 4.4 50A33 33 0 0 1 47.4 13.7L50 34L52.6 13.7A33 33 0 0 1 95.6 50C73 58 52 61 50 68Z" stroke-width="3"/><path d="M50 66C50 77 48.5 86 45 94" fill="none" stroke-width="7"/></g></svg>`

const STYLE = `:root{color-scheme:light dark;supported-color-schemes:light dark}`
  + `@media (max-width:480px){.g-card{padding:24px 18px!important}}`
  + `@media (prefers-color-scheme:dark){`
  + `.g-paper{background-color:${DARK.paper}!important}`
  + `.g-card{background-color:${DARK.card}!important;border-color:${DARK.border}!important}`
  + `.g-ink{color:${DARK.ink}!important}.g-muted{color:${DARK.muted}!important}.g-link{color:${DARK.link}!important}`
  + `.g-box{background-color:${DARK.box}!important}`
  + `.g-button{background-color:${DARK.button}!important}.g-button-text{color:${DARK.buttonText}!important}}`

/** The HTML part. */
export function mailHtml({ subject, locale, parts }: MailContent): string {
  const rows = parts.map((part, i) => {
    const { html, space } = partHtml(part)
    return `<tr><td style="padding-top:${i === 0 ? 0 : space}px">${html}</td></tr>`
  }).join('')
  // Filler after the preheader, so an inbox does not run on into the mail's first words.
  const filler = '&#8199;&#847;'.repeat(60)
  return `<!DOCTYPE html><html lang="${escape(locale)}"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">`
    + `<title>${escape(subject)}</title><style>${STYLE}</style></head>`
    + `<body class="g-paper" style="margin:0;padding:0;background-color:${LIGHT.paper};-webkit-text-size-adjust:100%">`
    + `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(preheaderOf(parts))}${filler}</div>`
    + `<table role="presentation" class="g-paper" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${LIGHT.paper}" style="background-color:${LIGHT.paper}"><tr><td align="center" style="padding:24px 12px 40px">`
    + `<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">`
    + `<tr><td class="g-ink" style="padding:0 4px 16px;font-family:${FONT};font-size:20px;line-height:24px;font-weight:800;letter-spacing:-0.5px;color:${LIGHT.ink}">${LEAF}Ginko</td></tr>`
    + `<tr><td class="g-card" bgcolor="${LIGHT.card}" style="background-color:${LIGHT.card};border:1px solid ${LIGHT.border};border-radius:16px;padding:28px 24px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`
    + `</td></tr></table>`
    + `<!--[if mso]></td></tr></table><![endif]-->`
    + `</td></tr></table></body></html>`
}
