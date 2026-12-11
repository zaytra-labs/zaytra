---
"zaytra": patch
---

The built-in SMTP App uses the platform Global ID type `SmtpConnection` (code 31) instead of code
1100, so every code from 1000 is free for project services and Apps.

Clients upgrading from beta.3 must refresh previously issued SMTP connection IDs.
