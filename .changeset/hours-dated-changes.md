---
'@lupinum/ginko': minor
'@lupinum/ginko-preset-gastro': minor
'@lupinum/ginko-content': minor
---

Change the opening hours to dated changes: a closure sets `closed` for some days and a season sets `week`, both as tasks of `hours()`, and `hoursOn`, `todayState`, `upcomingClosures` and the new `upcomingWeeks` read the bundle entry (`{ hours: { data, upcoming, holding } }`; the context has no `today`, any day reads what the bundle knows of it). Remove `hourPlans()`, `hours({ plans })`, `status.plans`, `closedOn`, `closed` on an item of other hours, `planOn`, `upcomingPlans`, `weekFor` and `closedOnClosure`; a schema with `status.plans` is refused and says what to write instead.
