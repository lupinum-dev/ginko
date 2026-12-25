# @lupinum/ginko-content

Files as a content source for [`@lupinum/ginko`](https://github.com/lupinum-dev/ginko/tree/main/packages/ginko).
At build time it reads `content/` and builds the same bundle the Ginko platform serves, so a site
reads files and platform content the same way, with `useGinko`. Use it for content that developers
maintain: docs, a blog, legal pages, a price list. It reads Markdown, YAML, JSON and CSV.

## Use

```bash
npm install @lupinum/ginko @lupinum/ginko-content
```

`@lupinum/ginko` is a peer dependency. Images get WebP variants through `sharp`, an optional peer dependency: install it
(`npm install sharp`, version 0.33 to 0.35) if your site has image files. `ginko check` runs without it.

A brick that `studio.bricks` does not name reads its entries from files. Its `body` names the
`f.markdown` field that the text of a file fills:

```ts
// ginko.config.ts, in defineSite
bricks: {
  docs: collection({
    label: 'Docs',
    listing: { title: 'title' },
    untranslated: 'hide', // an entry without a German file has no German page
    body: 'body',
    max: 500,
    order: 'manual',
    fields: { title: f.text('Title'), slug: f.slug('Address', { from: 'title' }), body: f.markdown('Text') },
  }),
},
entries: { docs: '/docs/[slug]' },
```

```text
content/docs/1.getting-started.md      one entry; the number is the order
content/docs/1.getting-started.de.md   its translation
```

The Ginko Nuxt module finds this package by itself. It serves the Markdown of a page with the page,
adds `<GinkoMarkdown>` and a search index. A file error fails the build and names the file.

Full guide: [Content from files](https://ginko.lupinum.com/docs/content-from-files).

## Stability

You install this package; you do not import it. The Ginko module and `ginko check` load it. Its
exports are the contract between the Ginko packages and can change in any release.

## License

MIT © Lupinum OG
