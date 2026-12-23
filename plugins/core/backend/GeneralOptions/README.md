---
title: GeneralOptions
slug: backends/general-options
description: "Core backend plugin defining the Sequelize model for site-wide MMGIS general configuration options."
---

The **GeneralOptions** backend plugin (`plugins/core/backend/GeneralOptions/`) registers the `generaloptions` Sequelize model used to store site-wide MMGIS settings (such as global appearance, feature flags, and administrative defaults).

- **Plugin ID:** `core-generaloptions`
- **Mount Path:** `/api/generaloptions` (read/write endpoints are exposed through the [Config](/MMGIS/backends/config/) plugin at `/api/configure/getGeneralOptions` and `/api/configure/updateGeneralOptions`)
- **MCP Support:** Exposed via the Config plugin's `get_general_options` / `update_general_options` MCP tools.

## Related Documentation

- [Configure → General Options](/MMGIS/configure/pages/general-options/)
- [Config Backend](/MMGIS/backends/config/)
