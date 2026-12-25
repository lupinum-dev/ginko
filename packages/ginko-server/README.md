# @lupinum/ginko-server

You do not install this package by hand. A platform project from `npm create ginko@latest my-cms -- --platform`
depends on it, and `ginko-platform setup` deploys it to Convex: the guide [Host the platform](https://ginko.lupinum.com/docs/host-the-platform) has the steps.
The sections below are the operator reference for Lupinum's own platform and for work on this repository.

The Ginko platform backend for [Convex](https://convex.dev): sites, entries, releases, uploads and
sign-in (Better Auth). It ships its Convex source in `convex/`; Convex bundles it when a host deploys.
Together with [`@lupinum/ginko-studio`](../ginko-studio) it forms the platform. `apps/platform` is the
reference host.

## Deploy the platform (Lupinum operators)

This package is the Convex project: its `convex.json` points the Convex CLI at `convex/` (with `sharp` as an
external package). `apps/platform` is the host for the UI; it extends `@lupinum/ginko-studio`. Function names
stay the same (`api.sites.meta` and so on), so existing deployments and data stay valid.

Every Convex command of the platform runs in `packages/ginko-server`, never in another folder. The Convex CLI
keeps `sharp` out of the bundle only when it runs next to the `package.json` that lists it; from `apps/platform` it
bundles `sharp`, and the deploy fails on Convex's Linux runtime.

**Releases.** Every production build on Vercel deploys the Convex functions first and then builds the Studio
(`apps/platform/vercel.json` runs `ginko-platform build --convex ../../packages/ginko-server`, the command every
platform project builds with). A failed Convex deploy fails the build, and the previous release stays live. Preview
builds deploy nothing; a build outside Vercel deploys only when `CONVEX_DEPLOY_KEY` holds a production key. The
Vercel project's root directory is `apps/platform`. A deploy key made in the Convex dashboard needs the rights
`deployment:deploy` and `deployment:functions:runInternalMutations`; without the second, the build deploys but only
warns that it could not start the data migrations.

**Preview builds** still run the Nuxt build, and it stops without `SITE_URL` and the Convex URLs. So choose one:
add **Preview** variables in Vercel that point at a separate staging Convex project (see
[Preview deployments](https://github.com/lupinum-dev/better-convex/blob/main/docs/content/docs/6.operations/3.deploy-to-vercel.md#preview-deployments)
in the better-convex docs), or turn off preview builds for this Vercel project. Never point a preview at the
production deployment or reuse production secrets.

**Operator commands** use `pnpm exec better-convex-nuxt convex env|run …`. The wrapper reads the target deployment only
from `.env.local` in the current folder; it ignores `CONVEX_*` variables in the shell and refuses `--prod`. For
production, keep a separate checkout of this repository with the dependencies installed, and put only a key for
admin tasks into its `packages/ginko-server/.env.local` (never commit it, check it before every command):

```dotenv
CONVEX_DEPLOY_KEY=prod:<deployment name>|<key>
```

Create that key in the Convex dashboard, in the production deployment's settings: a production deploy key that can
set environment variables and run functions. Your working checkout's `.env.local` selects the local backend.

First launch, in this order:

1. In the production checkout, set the Convex environment variables (table below). Give secrets on standard input,
   and make the proxy secret once, because Vercel needs the same value in step 2:

   ```bash
   export BCN_AUTH_PROXY_IP_SECRET="$(openssl rand -base64 32)"
   pnpm exec better-convex-nuxt convex env set SITE_URL https://platform.example
   printf '1:%s' "$(openssl rand -base64 32)" | pnpm exec better-convex-nuxt convex env set BETTER_AUTH_SECRETS
   printf '%s' "$BCN_AUTH_PROXY_IP_SECRET" | pnpm exec better-convex-nuxt convex env set BCN_AUTH_PROXY_IP_SECRET
   ```

   Do not print or commit the proxy secret.
2. In Vercel, set the Studio's environment variables (see the [`ginko-studio` README](../ginko-studio/README.md)),
   with `BCN_AUTH_PROXY_IP_SECRET` from step 1 (Sensitive), and `CONVEX_DEPLOY_KEY`: a deploy-only key (only the
   `deployment:deploy` permission), in the **Production** environment only and marked Sensitive. A preview build
   runs the code of any branch; with this key it could deploy that code to production. `SITE_URL` and
   `BCN_AUTH_PROXY_IP_SECRET` must be the same in Convex and Vercel, or sign-in fails with 403.
3. Deploy the production branch on Vercel. The build log shows the Convex deploy first, then the Nuxt build.
4. Create the auth signing key once, before the first sign-in:
   `pnpm exec better-convex-nuxt convex run auth:ensureSigningKey '{}'`. Check that
   `https://platform.example/api/auth/jwks` lists the returned `kid`.
5. For each new site:
   - `pnpm exec better-convex-nuxt convex run sites:bootstrap '{"slug":"linde","name":"Gasthaus zur Linde","url":"https://linde.example"}'`
   - `pnpm exec better-convex-nuxt convex run release:bootstrapKey '{"site":"linde","label":"CI","scopes":["release","check","pull","export"]}'`
     prints the push key once. It goes into the site's CI as `GINKO_KEY`. To revoke a leaked key, find its id
     with `release:pushKeys '{"site":"linde"}'` (it also shows `lastUsedAt`, stamped at most once an hour) and run
     `release:revokePushKeyAsOperator '{"key":"<id>"}'`. Owners and admins see the live keys on the Studio's Team
     page and can revoke them there. A developer can also run `npx ginko connect <Studio address>` in the website
     and confirm its code on the Studio's `/connect` page; the key it gets is labelled `connect: <folder>`.
   - `pnpm exec better-convex-nuxt convex run sites:setRefreshToken '{"slug":"linde","token":"<NUXT_GINKO_REVALIDATE_TOKEN of the site>"}'`
     (at least 32 characters). "Update website now" sends it to the site. A bundle request that carries it
     in `x-ginko-site-token` is not counted in the public rate limit.
6. Sign in once with an address from `GINKO_ADMIN_EMAILS`: that makes the first admin, who invites owners.

Later releases need no manual step, except the one-time runs listed in
[`internals/migrations.md`](../../internals/migrations.md). Before such a release reaches the production branch, back
up production; after it, run the step in the production checkout (order in `internals/migrations.md`). Keep each
Convex change compatible with the previous Studio: open tabs call the new functions until they reload.

## How long a sign-in lasts

A person stays signed in until they have not used the Studio for 30 days; each day of use starts the 30 days again. After
that they need a new code. "Sign out on other devices" in the account menu ends the person's other sessions at once. On a
shared computer, sign out when done: closing the browser does not end the session. When a member or an admin is removed,
the next call of their open session is refused. Agent keys and publishing keys use no session, so they do not end with one.

## Remove an admin

An admin can open every site of the platform. Taking the address out of `GINKO_ADMIN_EMAILS` only stops a sign-in from
making that person an admin; it does not take the right from someone who has it. When an operator leaves:

1. Take the address out of `GINKO_ADMIN_EMAILS` in the Convex deployment.
2. Find the user id, then remove the admin:

   ```bash
   pnpm exec better-convex-nuxt convex run members:admins '{}'                       # user id, address, still in the variable?
   pnpm exec better-convex-nuxt convex run members:removeAdmin '{"user":"<user id>"}'
   ```

   The next call of that person is refused, also in an open Studio, and a new sign-in does not bring the right back. The
   command refuses an address that is still in the variable. If you removed the wrong person, put the address back into
   the variable; the next sign-in makes them an admin again.
3. End what the removal leaves in place:
   - **Memberships.** A site that also has this person on its team still lets them in. Remove them on its Team page.
   - **Open invitations to an address of theirs.** An invitation works for 7 days, and an owner invitation gives every right on
     that site. Revoke it on the Team page.
   - **Publishing keys they made**, on the Team page or with `npx ginko connect`. These keys can no longer push content,
     but they still release, check, pull and export, because a site's CI may use them. For each site, run
     `release:pushKeys '{"site":"linde"}'` and look for the user id in `createdBy`. Put a new key into the CI first, then
     run `release:revokePushKeyAsOperator '{"key":"<id>"}'`.
   - **Keys made with `release:bootstrapKey`** show `bootstrap`, not a person. Replace the ones they may have copied.
   - **Agent keys they made** stop with the admin right. Where the person is still a member, the keys work with the
     rights of that membership until you remove it.
   - **What they planned** still happens: an entry that goes online on a day, or the deletion of a site. Owners and admins can
     cancel it in the Studio.
   - **Accounts and secrets outside Ginko:** the Convex and Vercel teams, Resend, the repository, `CONVEX_DEPLOY_KEY`, and
     the values in the table below. Whoever can run Convex commands on the deployment can make an admin again.

## Uploads stuck or failed

Every upload is `processing` until its run finishes, then `ready` or `failed`:

- `processing`: the file is stored and waits for the check (and, for photos, the processing). Normally done within
  seconds. A run that is lost (crash, timeout, a write that failed) is queued again by the `stuck uploads` cron every
  10 minutes; after three attempts the upload is `failed`.
- `ready`: done; the file is in the library.
- `failed`: the check or processing failed for good (`error` is the message key the uploader saw) or the attempts ran
  out. A retry makes sense after a service problem, not for a broken or forbidden file.

Members see failed uploads in the Studio under Files, "Problems", with a "Try again" button. Operators can do the same
for a whole site. Run these in `packages/ginko-server` like the other operator commands (the plain `npx convex run`
form works on a local backend):

```bash
pnpm exec better-convex-nuxt convex run ops:status '{}'                       # counts, stuck and failed rows (add "site":"<slug>"), migrations
pnpm exec better-convex-nuxt convex run uploads:retry '{"site":"<slug>"}'     # dry run: lists what would be queued
pnpm exec better-convex-nuxt convex run uploads:retry '{"site":"<slug>","dryRun":false}'
```

`uploads:retry` takes failed and stuck uploads, or `"ids":[...]` for single rows. It sets them back to `processing`
with 0 attempts and schedules one run per row, 2 seconds apart. A row whose stored original is gone is not touched; it
is listed in `missing`. The daily sweep removes failed uploads that no content uses after 24 hours.

## Data migrations

One-time data migrations run by themselves after a deploy: the production build calls
`npx convex run --prod migrations:runPending` right after `convex deploy` and prints one line, for example
`Migrations: all 5 done.` or `Migrations: started <name> (2 pending)`. They run in the background, one after the
other, and nobody runs them by hand. A fresh deployment records them all as done without running any. If you deploy
without `ginko-platform build`, run the same two commands:

```bash
npx convex deploy
npx convex run --prod migrations:runPending
```

`ops:status` shows `migrations`: how many are done, which are pending, the running one, and a stopped one with its
error. A stopped migration starts again from where it stopped with the next deploy. Take a backup in the Convex
dashboard before an update whose changelog names a migration. Rules for writing one:
[internals/migrations.md](../../internals/migrations.md).

## Image variants (srcset)

New image uploads get WebP copies at 480, 960 and 1600 px wide (only those narrower than the image). Images
uploaded before that get them from a data migration after the deploy (20 files per page).

## Markdown trees

Every live entry stores the parsed trees of its Markdown texts in the `entryTrees` table, so the public bundle parses
nothing. An entry keeps the trees of the parser it was saved with. A release that changes the parser's output (comark, its
plugins or Ginko's Markdown rules) adds a data migration that writes them again (`entries:migrateStorage`, 10 entries
per page, then the byte counters are recounted), so every deployment gets it with its next deploy.
`pnpm exec better-convex-nuxt convex run entries:storageStatus '{}'` checks the result, one site per call (pass the
returned `cursor`).

## Environment variables

Set them in the Convex deployment (not in `.env.local`).

| Name | Purpose |
| --- | --- |
| `SITE_URL` | Public origin of the platform UI, the same value as the UI's `SITE_URL`. Used for sign-in, mail links and the upload CORS check. |
| `BETTER_AUTH_SECRETS` | Required. Signing secrets for sessions, as `<version>:<secret>`, for example `1:` followed by `openssl rand -base64 32`; rotate as `2:new,1:old`. Only Convex needs it, not Vercel. |
| `BCN_AUTH_PROXY_IP_SECRET` | Required. The same secret as in the UI: it proves that the UI set the client IP header. |
| `GINKO_ADMIN_EMAILS` | Comma-separated addresses. A sign-in with one of them makes an admin. Removing an address does not take the right away: see [Remove an admin](#remove-an-admin). |
| `GINKO_MAIL` | How mail is sent: `resend` (hosted) or `outbox` (local and test sink). |
| `GINKO_MAIL_FROM` | Sender address for mail sent through Resend. |
| `RESEND_API_KEY` | API key for Resend when `GINKO_MAIL=resend`. |
| `GINKO_LOCAL` | `1` only on a local deployment: enables the demo seed and `devPush`. Never set it on a hosted one. |
| `GINKO_DEMO` | `1` only on the demo platform (lupinum-ginko-demo): lets the demo reset (`pnpm templates demo-reset`) clear a site before it loads its content again. Never set it on a platform with client sites. |

## Local backend

`pnpm --filter @ginko/platform convex` starts `better-convex-nuxt convex dev --anonymous` in this folder: a local backend (no
account, no cloud). It writes the deployment and its URLs to `packages/ginko-server/.env.local` (git-ignored); the
scripts in `scripts/` and `apps/platform` (`pnpm dev`, the e2e tests) read that one file. State lives in
`packages/ginko-server/.convex`.

## Tests

`pnpm exec vitest run --project convex` from the repo root runs the tests in `test/` with `convex-test`.
