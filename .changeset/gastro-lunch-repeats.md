---
'@lupinum/ginko-preset-gastro': minor
'@lupinum/ginko': patch
---

Change `lunch()` to one collection with one entry per week (`repeats`): the page reads `useGinko('lunch').value.current` and `.next`, and the tasks are "Mittagsmenü dieser Woche" and "Nächste Woche eintragen". `lunchPlans()`, `lunchWeekOn` and the `weekOf` option are removed.
