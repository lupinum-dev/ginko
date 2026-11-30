---
"@lupinum/ginko": minor
---

Add `format: 'link'` for a text field (`f.text(label, { format: 'link' })`): a page of the site, an anchor, a web address or a mail or phone link; a relative address such as `about/team` is refused with a sentence that says how to write it, a picked page reaches the site as its path in the bundle's language, and a picked page that leads nowhere is refused at save, while `ginko check` also reports a typed address of the site that leads nowhere.
