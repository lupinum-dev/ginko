---
'@lupinum/ginko': minor
---

Change `useGinko`, `useGinkoEntry`, `useGinkoQuery` and `useGinkoNeighbors` to return a promise: write `await` before every call, and in a composable take the Nuxt context (`useRoute`, `useI18n`, another reader) before the first `await` and read several bricks with `Promise.all`.
