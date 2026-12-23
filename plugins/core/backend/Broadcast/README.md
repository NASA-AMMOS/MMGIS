---
title: Broadcast
slug: backends/broadcast
description: "Backend plugin that fans out real-time layer update events to connected MMGIS clients over WebSockets."
---

The **Broadcast** backend plugin (`plugins/core/backend/Broadcast/`) pushes real-time notifications over MMGIS's WebSocket server so active map clients refresh layers without reloading the page.

- **Plugin ID:** `core-broadcast`
- **Mount Path:** `/api/broadcast`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/broadcast/layerUpdate` | Broadcasts a layer-updated event to connected WebSocket clients subscribed to the target mission/layer. |

## Related Documentation

- [Real-Time Collaboration & WebSockets](/MMGIS/miscellaneous/websockets/)
- [Webhooks Backend](/MMGIS/backends/webhooks/)
