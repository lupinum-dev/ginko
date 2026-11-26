<script setup lang="ts">
import { formatMoney, valuesOn } from '@lupinum/ginko'
import { timesOf, weekdayNames, type Weekday } from '@lupinum/ginko-preset-gastro'

const hours = useGinko('hours')
const today = useGinkoToday()
// Today's values (`valuesOn`): a season or a closure that holds today, also when the page was built before today.
const todays = computed(() => valuesOn(hours.value, today.value))
const week = computed(() => todays.value.data.week)
// "Heute geschlossen" in the Studio closes the whole day; its name, when given, is the reason.
const closedToday = computed(() => (todays.value.data.closed === true ? { reason: todays.value.by.closed?.name } : undefined))
// The week starts on Monday (`week` in ginko.config.ts).
const days: Weekday[] = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']
const menu = useGinko('menu')
const { language } = useI18n()
// Each dish with its values of today (`valuesOn`): one turned off with "onMenu" is left out; one marked "Gericht heute
// aus" in the Studio stays, with `soldOut`.
const dishes = computed(() => menu.value.items.map((i) => ({ ...i, data: valuesOn(i, today.value).data })).filter((i) => i.data.onMenu !== false).map((i) => ({ ...i, soldOut: i.data.soldOut === true })))
const categories = [['starters', 'Starters'], ['soups', 'Soups'], ['mains', 'Mains'], ['desserts', 'Desserts'], ['drinks', 'Drinks']] as const
useGinkoSeo({ title: 'Menu and opening hours' })
</script>

<template>
  <main>
    <h1>Opening hours</h1>
    <p v-if="closedToday" class="closed-today">{{ closedToday.reason ? `Closed today: ${closedToday.reason}` : 'Closed today' }}</p>
    <table>
      <tbody>
        <tr v-for="day in days" :key="day">
          <th scope="row">{{ weekdayNames.en[day] }}</th>
          <td>{{ week[day].closed ? 'Closed' : timesOf(week[day], 'and') }}</td>
        </tr>
      </tbody>
    </table>
    <h1>Menu</h1>
    <section v-for="[key, title] in categories.filter(([k]) => dishes.some((i) => i.data.category === k))" :key="key">
      <h2>{{ title }}</h2>
      <ul>
        <li v-for="dish in dishes.filter((i) => i.data.category === key)" :key="dish.id">
          <strong>{{ dish.data.name }}</strong><template v-if="dish.soldOut"> (sold out today)</template>, {{ formatMoney(dish.data.price, language) }}
          <br>{{ dish.data.description }}
        </li>
      </ul>
    </section>
  </main>
</template>

<style scoped>
.closed-today { font-weight: 600; }
</style>
