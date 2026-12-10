import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// Packages tests mount SFCs and import Nuxt runtime shims; the Studio's project adds its setup file.
const packages = {
  // Editor field components are mounted as SFCs in tests.
  plugins: [vue()],
  // The Nuxt runtime composables import '#imports' and '#ginko/schema'; tests get small shims.
  resolve: {
    alias: [
      // The Studio layer's own alias (nuxt.config.ts): its components import their siblings through it.
      { find: /^@studio\//, replacement: fileURLToPath(new URL('packages/ginko-studio/app/', import.meta.url)) },
      // The stylesheets of ginko-components (see the Studio's nuxt.config.ts); tests do not need their content.
      { find: /^@ginko-components\//, replacement: fileURLToPath(new URL('packages/ginko-components/src/runtime/', import.meta.url)) },
      // Feature code of the templates (templates/_features) imports Ginko by package name, as a template does; the folder
      // has no node_modules of its own.
      // The gastro starters (packages/create-ginko/presets) import the preset by package name too.
      { find: /^@lupinum\/ginko-preset-gastro$/, replacement: fileURLToPath(new URL('packages/ginko-preset-gastro/src/index.ts', import.meta.url)) },
      { find: /^@lupinum\/ginko\/patterns$/, replacement: fileURLToPath(new URL('packages/ginko/src/patterns/index.ts', import.meta.url)) },
      { find: /^@lupinum\/ginko$/, replacement: fileURLToPath(new URL('packages/ginko/src/index.ts', import.meta.url)) },
      { find: /^#imports$/, replacement: fileURLToPath(new URL('packages/ginko/test/shims/imports.ts', import.meta.url)) },
      { find: /^#convex\/api$/, replacement: fileURLToPath(new URL('packages/ginko-studio/test/shims/convex-api.ts', import.meta.url)) },
      { find: /^#ginko\/og$/, replacement: fileURLToPath(new URL('packages/ginko/test/shims/og.ts', import.meta.url)) },
      { find: /^#ginko\/schema-org$/, replacement: fileURLToPath(new URL('packages/ginko/test/shims/schema-org.ts', import.meta.url)) },
      { find: /^#docs-icons$/, replacement: fileURLToPath(new URL('packages/ginko-docs/test/shims/docs-icons.ts', import.meta.url)) },
      { find: /^#ginko\/schema$/, replacement: fileURLToPath(new URL('packages/ginko/test/shims/schema.ts', import.meta.url)) },
    ],
  },
}

export default defineConfig({
  test: {
    projects: [
      {
        ...packages,
        test: { name: 'packages', include: ['packages/*/test/**/*.test.ts', 'sites/*/test/**/*.test.ts', 'scripts/test/**/*.test.ts'], exclude: ['packages/ginko-server/**', 'packages/ginko-studio/**', '**/node_modules/**'] },
      },
      {
        ...packages,
        // Registers Nuxt's built-ins and the Studio's auto-imported siblings for every mount (see the file).
        test: { name: 'studio', include: ['packages/ginko-studio/test/**/*.test.ts'], setupFiles: ['packages/ginko-studio/test/setup.ts'] },
      },
      // convex-test runs Convex functions in the edge-runtime environment (see its docs).
      {
        test: {
          name: 'convex',
          include: ['packages/ginko-server/test/**/*.test.ts'],
          environment: 'edge-runtime',
          setupFiles: ['packages/ginko-server/test/clock.ts'],
          server: { deps: { inline: ['convex-test'] } },
        },
      },
    ],
  },
})
