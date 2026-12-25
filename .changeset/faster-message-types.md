---
"@lupinum/ginko-i18n": patch
---

Fix slow type checks on sites with many messages. TypeScript worked out the parameters of `t` for all keys at once, in time that grew with the square of their number: a check with 1,200 keys took 5.8 seconds and now takes 0.3. The rules of `t` stay the same.
