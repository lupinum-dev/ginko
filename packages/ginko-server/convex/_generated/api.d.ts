/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as agent from "../agent.js";
import type * as auth from "../auth.js";
import type * as backup from "../backup.js";
import type * as bundle from "../bundle.js";
import type * as changes from "../changes.js";
import type * as cleanup from "../cleanup.js";
import type * as connect from "../connect.js";
import type * as crons from "../crons.js";
import type * as datedChanges from "../datedChanges.js";
import type * as demo from "../demo.js";
import type * as entries from "../entries.js";
import type * as facts from "../facts.js";
import type * as files from "../files.js";
import type * as http from "../http.js";
import type * as icons from "../icons.js";
import type * as image from "../image.js";
import type * as images from "../images.js";
import type * as invites from "../invites.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_agentTools from "../lib/agentTools.js";
import type * as lib_approved from "../lib/approved.js";
import type * as lib_content from "../lib/content.js";
import type * as lib_corpus from "../lib/corpus.js";
import type * as lib_dated from "../lib/dated.js";
import type * as lib_diff from "../lib/diff.js";
import type * as lib_doorStatus from "../lib/doorStatus.js";
import type * as lib_entries_args from "../lib/entries/args.js";
import type * as lib_entries_checks from "../lib/entries/checks.js";
import type * as lib_entries_datedSave from "../lib/entries/datedSave.js";
import type * as lib_entries_lines from "../lib/entries/lines.js";
import type * as lib_entries_names from "../lib/entries/names.js";
import type * as lib_entries_pending from "../lib/entries/pending.js";
import type * as lib_entries_period from "../lib/entries/period.js";
import type * as lib_entries_publishing from "../lib/entries/publishing.js";
import type * as lib_entries_reads from "../lib/entries/reads.js";
import type * as lib_entries_save from "../lib/entries/save.js";
import type * as lib_entries_storage from "../lib/entries/storage.js";
import type * as lib_entries_structure from "../lib/entries/structure.js";
import type * as lib_entries_versions from "../lib/entries/versions.js";
import type * as lib_fail from "../lib/fail.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_history from "../lib/history.js";
import type * as lib_i18n from "../lib/i18n.js";
import type * as lib_icons from "../lib/icons.js";
import type * as lib_input from "../lib/input.js";
import type * as lib_ledger from "../lib/ledger.js";
import type * as lib_library from "../lib/library.js";
import type * as lib_lifecycle from "../lib/lifecycle.js";
import type * as lib_list from "../lib/list.js";
import type * as lib_mailParts from "../lib/mailParts.js";
import type * as lib_migrations from "../lib/migrations.js";
import type * as lib_modelChange from "../lib/modelChange.js";
import type * as lib_names from "../lib/names.js";
import type * as lib_pending from "../lib/pending.js";
import type * as lib_periods from "../lib/periods.js";
import type * as lib_planned from "../lib/planned.js";
import type * as lib_policy from "../lib/policy.js";
import type * as lib_publicness from "../lib/publicness.js";
import type * as lib_reminders from "../lib/reminders.js";
import type * as lib_search from "../lib/search.js";
import type * as lib_siteUrl from "../lib/siteUrl.js";
import type * as lib_status from "../lib/status.js";
import type * as lib_stopped from "../lib/stopped.js";
import type * as lib_translation from "../lib/translation.js";
import type * as lib_trees from "../lib/trees.js";
import type * as lib_upgrade from "../lib/upgrade.js";
import type * as lib_waiting from "../lib/waiting.js";
import type * as lib_write from "../lib/write.js";
import type * as mail from "../mail.js";
import type * as members from "../members.js";
import type * as migrations from "../migrations.js";
import type * as navigation from "../navigation.js";
import type * as ops from "../ops.js";
import type * as planned from "../planned.js";
import type * as proposals from "../proposals.js";
import type * as push from "../push.js";
import type * as refresh from "../refresh.js";
import type * as release from "../release.js";
import type * as reminders from "../reminders.js";
import type * as retention from "../retention.js";
import type * as routes_bundle from "../routes/bundle.js";
import type * as routes_connect from "../routes/connect.js";
import type * as routes_export from "../routes/export.js";
import type * as routes_file from "../routes/file.js";
import type * as routes_key from "../routes/key.js";
import type * as routes_mcp from "../routes/mcp.js";
import type * as routes_push from "../routes/push.js";
import type * as routes_release from "../routes/release.js";
import type * as routes_upload from "../routes/upload.js";
import type * as search from "../search.js";
import type * as seed from "../seed.js";
import type * as siteDeletion from "../siteDeletion.js";
import type * as sites from "../sites.js";
import type * as tasks from "../tasks.js";
import type * as uploads from "../uploads.js";
import type * as uploadsNode from "../uploadsNode.js";
import type * as views from "../views.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  agent: typeof agent;
  auth: typeof auth;
  backup: typeof backup;
  bundle: typeof bundle;
  changes: typeof changes;
  cleanup: typeof cleanup;
  connect: typeof connect;
  crons: typeof crons;
  datedChanges: typeof datedChanges;
  demo: typeof demo;
  entries: typeof entries;
  facts: typeof facts;
  files: typeof files;
  http: typeof http;
  icons: typeof icons;
  image: typeof image;
  images: typeof images;
  invites: typeof invites;
  "lib/access": typeof lib_access;
  "lib/agentTools": typeof lib_agentTools;
  "lib/approved": typeof lib_approved;
  "lib/content": typeof lib_content;
  "lib/corpus": typeof lib_corpus;
  "lib/dated": typeof lib_dated;
  "lib/diff": typeof lib_diff;
  "lib/doorStatus": typeof lib_doorStatus;
  "lib/entries/args": typeof lib_entries_args;
  "lib/entries/checks": typeof lib_entries_checks;
  "lib/entries/datedSave": typeof lib_entries_datedSave;
  "lib/entries/lines": typeof lib_entries_lines;
  "lib/entries/names": typeof lib_entries_names;
  "lib/entries/pending": typeof lib_entries_pending;
  "lib/entries/period": typeof lib_entries_period;
  "lib/entries/publishing": typeof lib_entries_publishing;
  "lib/entries/reads": typeof lib_entries_reads;
  "lib/entries/save": typeof lib_entries_save;
  "lib/entries/storage": typeof lib_entries_storage;
  "lib/entries/structure": typeof lib_entries_structure;
  "lib/entries/versions": typeof lib_entries_versions;
  "lib/fail": typeof lib_fail;
  "lib/files": typeof lib_files;
  "lib/history": typeof lib_history;
  "lib/i18n": typeof lib_i18n;
  "lib/icons": typeof lib_icons;
  "lib/input": typeof lib_input;
  "lib/ledger": typeof lib_ledger;
  "lib/library": typeof lib_library;
  "lib/lifecycle": typeof lib_lifecycle;
  "lib/list": typeof lib_list;
  "lib/mailParts": typeof lib_mailParts;
  "lib/migrations": typeof lib_migrations;
  "lib/modelChange": typeof lib_modelChange;
  "lib/names": typeof lib_names;
  "lib/pending": typeof lib_pending;
  "lib/periods": typeof lib_periods;
  "lib/planned": typeof lib_planned;
  "lib/policy": typeof lib_policy;
  "lib/publicness": typeof lib_publicness;
  "lib/reminders": typeof lib_reminders;
  "lib/search": typeof lib_search;
  "lib/siteUrl": typeof lib_siteUrl;
  "lib/status": typeof lib_status;
  "lib/stopped": typeof lib_stopped;
  "lib/translation": typeof lib_translation;
  "lib/trees": typeof lib_trees;
  "lib/upgrade": typeof lib_upgrade;
  "lib/waiting": typeof lib_waiting;
  "lib/write": typeof lib_write;
  mail: typeof mail;
  members: typeof members;
  migrations: typeof migrations;
  navigation: typeof navigation;
  ops: typeof ops;
  planned: typeof planned;
  proposals: typeof proposals;
  push: typeof push;
  refresh: typeof refresh;
  release: typeof release;
  reminders: typeof reminders;
  retention: typeof retention;
  "routes/bundle": typeof routes_bundle;
  "routes/connect": typeof routes_connect;
  "routes/export": typeof routes_export;
  "routes/file": typeof routes_file;
  "routes/key": typeof routes_key;
  "routes/mcp": typeof routes_mcp;
  "routes/push": typeof routes_push;
  "routes/release": typeof routes_release;
  "routes/upload": typeof routes_upload;
  search: typeof search;
  seed: typeof seed;
  siteDeletion: typeof siteDeletion;
  sites: typeof sites;
  tasks: typeof tasks;
  uploads: typeof uploads;
  uploadsNode: typeof uploadsNode;
  views: typeof views;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
