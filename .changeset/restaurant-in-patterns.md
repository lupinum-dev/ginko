---
"@lupinum/ginko": minor
---

Add the restaurant bricks and rules of `@lupinum/ginko-preset-gastro` to `@lupinum/ginko/patterns`: `menu()`, `lunch()`, `restaurantJsonLd` and the option `for: 'restaurant'` of `hours()`, `notices()` and `events()`, which gives the same stored model as the old package. The hours rules now say once in the server's log when they get neither `calendar` nor `country` and so count no public holidays.
