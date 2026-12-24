<!-- The old address of the change log ("Verlauf"): Changes holds it now (slice 4, B3). Links in older mails and
     bookmarks land here; the query (`?entry=`) goes along. Temporary: internals/migrations.md. -->
<script setup lang="ts">
definePageMeta({ redirect: (to) => ({ path: `/s/${String(to.params.site)}/changes`, query: to.query }) })
</script>

<template>
  <div />
</template>
