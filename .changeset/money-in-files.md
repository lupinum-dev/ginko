---
"@lupinum/ginko": patch
"@lupinum/ginko-content": patch
---

Fix money in content files for currencies that do not have two decimals: `1250` in a JPY field is ¥1,250, and `12.345` in a KWD field keeps its three decimals. Currencies with two decimals do not change. If a site in another currency wrote adjusted numbers in its files to work around this, write the real amounts again.
