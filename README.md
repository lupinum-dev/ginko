# Ginko

Ginko is a content system for Nuxt websites. A site lists its content types in `ginko.config.ts` and
reads its content from Markdown and data files in its own repository, or from the Ginko platform,
where owners, staff and AI agents edit it together. You host the platform yourself: see [Host the
platform](https://ginko.lupinum.com/docs/host-the-platform).
Languages, SEO, sitemaps, search and a link check come with it.

```bash
npm create ginko@latest my-site
cd my-site
npm install
npm run dev
```

Documentation: [ginko.lupinum.com](https://ginko.lupinum.com). Requirements: Node 22.22.3+,
24.15+ or 26, and Nuxt 4.6+ or Nuxt 5.

## Packages

| Package | What it does |
|---|---|
| [`@lupinum/ginko`](packages/ginko) | Config, field types, the Nuxt module and the `ginko` CLI |
| [`@lupinum/ginko-i18n`](packages/ginko-i18n) | Languages, translated URLs and message formats; also works without the rest of Ginko |
| [`@lupinum/ginko-content`](packages/ginko-content) | Markdown and data files as the content source |
| [`@lupinum/ginko-components`](packages/ginko-components) | Markdown components (callouts, tabs, cards, …) and a shadcn-vue registry |
| [`@lupinum/ginko-docs`](packages/ginko-docs) | A Nuxt layer for documentation sites |
| [`@lupinum/ginko-preset-gastro`](packages/ginko-preset-gastro) | Ready-made content types for restaurants: hours, menus, lunch, events |
| [`create-ginko`](packages/create-ginko) | `npm create ginko`: starts a new site |

The platform lives here too: `packages/ginko-server` (Convex backend), `packages/ginko-studio` (the
editing app), `packages/ginko-editor` (its rich text editor) and `apps/platform` (the host of
Lupinum's own platform). `npm create ginko@latest my-cms -- --platform` creates a project that
runs it. `sites/` holds the demo sites and `contracts/` their published schemas.

## Work on it

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm check:contracts
pnpm e2e          # all sites in a browser, against a fake platform
pnpm check:pack   # packs the released packages, installs a new site from the tarballs, builds and serves it
```

The platform and Studio locally, on a local Convex backend (never a cloud deployment):

```bash
pnpm --filter @ginko/platform convex                               # keep it running; runs in packages/ginko-server, writes its .env.local
node --experimental-strip-types scripts/setup-local.ts           # once per new backend: env vars, signing key (local:dev does this itself)
node --experimental-strip-types scripts/push-local.ts             # the restaurant site (or: saas, docs, …)
node --experimental-strip-types scripts/seed-local.ts             # demo content, owner and cook invites
cd apps/platform && pnpm e2e                                       # Studio tests; starts Nuxt on 3100, the site on 3000
```

Docs for site developers: [sites/docs/content/docs](sites/docs/content/docs). Releases:
[RELEASING.md](RELEASING.md). Contributing: [CONTRIBUTING.md](.github/CONTRIBUTING.md). Security reports:
[SECURITY.md](.github/SECURITY.md).

## License

MIT © Lupinum OG
