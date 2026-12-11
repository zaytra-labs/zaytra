---
"zaytra": patch
---

Notification templates escape values as HTML only in the HTML body of an email. The subject, the
plain-text part and SMS text contain values as they are, so links with query parameters work in the
plain-text part, and the plain-text part generated from HTML decodes every entity.
