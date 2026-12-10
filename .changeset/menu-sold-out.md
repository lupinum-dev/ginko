---
'@lupinum/ginko-preset-gastro': minor
---

Change "sold out" on the menu to a switch `soldOut` with the task "Gericht heute aus" for today (`menu()` has `timeline: { public: ['price', 'soldOut'] }`), and add the task "Saisongericht" for a dish on the menu the same days every year; remove `soldOutOn` and `dishOn`.
