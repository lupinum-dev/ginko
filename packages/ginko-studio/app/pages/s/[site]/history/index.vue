<!-- The old address of the change log ("Verlauf"): Changes holds it now (slice 4, B3). Links in older mails and
     bookmarks land here; the query (`?entry=`) and a hash (`#<request>`) go along. Temporary: internals/migrations.md. -->
<script setup lang="ts">
definePageMeta({ redirect: (to) => ({ path: `/s/${String(to.params.site)}/changes`, query: to.query, hash: to.hash }) })
</script>

<template>
  <div />
</template>
