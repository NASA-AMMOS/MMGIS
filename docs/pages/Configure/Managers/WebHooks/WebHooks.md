---
layout: page
title: WebHooks
permalink: /configure/managers/webhooks
parent: Managers
grand_parent: Configure
---

# WebHooks

The **WebHooks** page (`configure/src/pages/WebHooks/`, SuperAdmin-only) configures outbound HTTP webhooks triggered by Draw tool file changes.

## Configuration

- **Actions:** Subscribe to Draw file `DrawFileAdd`, `DrawFileChange`, or `DrawFileDelete` events.
- **HTTP Target:** Configure the destination URL, HTTP method, custom headers, and JSON body template with Draw event variable injection.
- **Testing:** Verify webhook payloads and connectivity using the built-in test endpoints (`/api/testwebhooks/*`).
