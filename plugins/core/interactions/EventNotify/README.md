---
title: EventNotify
slug: plugins/interactions/event-notify
description: "Postamble-phase interaction plugin that dispatches a newActiveFeature CustomEvent on document."
---

**EventNotify** (`core-interaction-event-notify`) runs in the `postamble` phase and dispatches a `newActiveFeature` `CustomEvent` on `document` so embedded integrations and external JavaScript API listeners can react to feature selection.

- **Plugin ID:** `core-interaction-event-notify`
- **Phase:** `postamble`
- **Related:** [JavaScript API](/MMGIS/apis/javascript/)
