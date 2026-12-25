---
"@lupinum/ginko-server": patch
---

Add two operator commands to take platform rights away from a former admin: `members:admins` lists the admins, `members:removeAdmin` removes one, and the next call of that person is refused. Before, an admin kept access to every site after the address left `GINKO_ADMIN_EMAILS`. The README lists what else to end, such as publishing keys.
