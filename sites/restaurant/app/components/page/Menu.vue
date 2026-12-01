<script setup lang="ts">
import { formatMoney } from '@lupinum/ginko'

const langOf = useGinkoLang()

const { labels, lang, today } = useSite()
const { t, format, language } = useI18n()
const menu = useGinko('menu')
const in14Days = computed(() => new Date(Date.parse(`${today.value}T12:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10))
/** "ab 1. November 19,50 €" when a new price starts within 14 days (the dish's `upcoming`, a dated change). */
function nextPriceLine(item: (typeof menu.value.items)[number]) {
  const next = item.upcoming?.find((change) => change.data.price && change.from > today.value && change.from <= in14Days.value)
  return next?.data.price && t('priceFrom', { date: format.date(next.from, { day: 'numeric', month: 'long' }), price: formatMoney(next.data.price, language.value) })
}
const order = ['starters', 'soups', 'mains', 'desserts', 'drinks']
// `useGinko` gives each dish its values of today, also from a bundle made before today: dishes taken off the menu
// (after their season) are left out; a dish sold out today ("Gericht heute aus") stays, marked "heute aus".
const onMenu = computed(() => menu.value.items.filter((i) => i.data.onMenu !== false).map((i) => ({ ...i, soldOut: i.data.soldOut === true })))
const groups = computed(() => order
  .map((key) => ({ key, title: labels.value.categories[key]!, items: onMenu.value.filter((i) => i.data.category === key) }))
  .filter((g) => g.items.length))
// A new dish in the Studio preview has no price or allergens until they are typed in.
const used = computed(() => [...new Set(onMenu.value.flatMap((i) => i.data.allergens ?? []))].sort())
useSeoMeta({ title: () => `${t('menu')} | Gasthaus zur Linde` })
</script>

<template>
  <div class="wrap card">
    <h1 class="page-title">{{ t('menu') }}</h1>
    <p class="lede intro">{{ t('menuIntro') }}</p>
    <section v-for="g in groups" :key="g.key" class="group" :aria-labelledby="`cat-${g.key}`">
      <h2 :id="`cat-${g.key}`">{{ g.title }}</h2>
      <ul class="dishes">
        <li v-for="item in g.items" :key="item.id" v-ginko="item" class="dish" :class="{ 'sold-out': item.soldOut }">
          <div class="line">
            <!-- The space keeps "heute aus" a word of its own for screen readers ("…vom Kalb heute aus"). -->
            <h3><span :lang="langOf(item, 'name')">{{ item.data.name }}</span><template v-if="item.soldOut">{{ ' ' }}<span class="out" data-test="sold-out">{{ t('soldOutToday') }}</span></template></h3>
            <span v-if="item.data.price" class="price">{{ formatMoney(item.data.price, language) }}</span>
          </div>
          <p v-if="nextPriceLine(item)" class="next-price" data-test="next-price">{{ nextPriceLine(item) }}</p>
          <p v-if="item.data.description" class="desc" :lang="langOf(item, 'description')">{{ item.data.description }}</p>
          <p class="meta">
            <span v-if="item.data.veg !== 'none'" class="veg">{{ labels.veg[item.data.veg] }}</span>
            <Allergens :codes="item.data.allergens ?? []" />
          </p>
        </li>
      </ul>
    </section>
    <AllergenKey :codes="used" />
  </div>
</template>

<style scoped>
.intro { margin-top: 12px; }
.group { margin-top: 48px; }
.group h2 { font-size: clamp(1.6rem, 1.3rem + 1.2vw, 2.25rem); padding-bottom: 10px; border-bottom: 2px solid var(--ink); }
.dishes { list-style: none; margin: 0; padding: 0; }
.dish { padding: 16px 0; border-bottom: 1px solid var(--rule); display: grid; gap: 4px; }
.line { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; }
h3 { font-size: 1.3rem; font-weight: 500; }
.out { margin-left: 4px; padding: 1px 8px; border-radius: 999px; background: var(--bluete); color: var(--ink); font-family: var(--sans); font-size: 0.85rem; font-weight: 700; vertical-align: 0.15em; white-space: nowrap; }
.sold-out h3 > span:first-child, .sold-out .price { color: var(--ink-2); }
.line .price { font-size: 1.15rem; }
.next-price { font-size: 0.95rem; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.desc { color: var(--ink-2); max-width: 60ch; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; margin-top: 4px; }
.veg { font-size: 0.9rem; font-weight: 700; color: var(--linde-ink); }
.card > * { max-width: 46rem; }
</style>
