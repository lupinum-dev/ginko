# @lupinum/ginko-preset-gastro

**Deprecated.** The restaurant bricks and the opening-hours rules are part of
[`@lupinum/ginko`](https://github.com/lupinum-dev/ginko/tree/main/packages/ginko) now: import them from
`@lupinum/ginko/patterns`. This package gives them under the old names for one more minor version (0.20) and then ends.
A site that updates it keeps the same stored model and the same results.

To move a site, change the import and state what this package assumed:

```ts
// Before
import { events, hours, menu, notices, todayState } from '@lupinum/ginko-preset-gastro'
hours()
todayState({ hours }, today)

// After
import { events, hours, menu, notices, todayState } from '@lupinum/ginko/patterns'
hours({ for: 'restaurant' }) // also notices and events
todayState({ hours, calendar: 'AT' }, today) // or `country`; neither means no public holidays
```

Do not change only the import: `hours()`, `notices()` and `events()` without the option are the general bricks, with
another stored model. [Upgrade Ginko](https://ginko.lupinum.com/docs/upgrade#the-restaurant-kit-moved) lists every
difference, and the [Restaurant reference](https://ginko.lupinum.com/docs/restaurant-reference) every brick and rule.

## License

MIT © Lupinum OG
