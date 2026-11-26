<script setup lang="ts">
import { formatMoney } from '@lupinum/ginko'
import { timesOf, weekdayNames, type Weekday } from '@lupinum/ginko-preset-gastro'

const hours = useGinko('hours')
// The week starts on Monday (`week` in ginko.config.ts).
const days: Weekday[] = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']
const menu = useGinko('menu')
const { language } = useI18n()
// A dish turned off with "onMenu" is left out; one sold out today stays, marked. The values are today's, so a dish
// marked "Gericht heute aus" in the Studio has `soldOut`.
const dishes = computed(() => menu.value.items.filter((i) => i.data.onMenu !== false).map((i) => ({ ...i, soldOut: i.data.soldOut === true })))
const categories = [['starters', 'Starters'], ['soups', 'Soups'], ['mains', 'Mains'], ['desserts', 'Desserts'], ['drinks', 'Drinks']] as const
useGinkoSeo({ title: 'Menu and opening hours' })
</script>

<template>
  <main>
    <h1>Opening hours</h1>
    <table>
      <tbody>
        <tr v-for="day in days" :key="day">
          <th scope="row">{{ weekdayNames.en[day] }}</th>
          <td>{{ hours.data.week[day].closed ? 'Closed' : timesOf(hours.data.week[day], 'and') }}</td>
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
