---
title: Search
slug: plugins/components/search
description: "Global top-bar feature search component with autocomplete and configurable cross-layer search groups."
---

The **Search** component (`plugins/core/components/Search/`) adds a persistent global feature search bar with autocomplete to the MMGIS top bar, allowing users to query vector and GeoDataset layers and jump directly to matching features on the 2D Map and 3D Globe.

- **Plugin ID:** `core-search`
- **Configure Location:** [Configure → Tabs → Components](/MMGIS/configure/tabs/components/)

## Configuration (`variables.searchGroups`)

Bundle multiple vector layers under a shared search group and search template:

| Field | Type | Description |
| --- | --- | --- |
| `searchGroup` | text | Display name for the search group (e.g., `"Geodatasets"`, `"Waypoints"`). |
| `searchConstruct` | text | Property template queried in search mode (e.g., `"(name) (category)"`). |
| `hideSublayers` | checkbox | When checked, shows only the group header in the search UI instead of individual member layers (`default: false`). |
| `layers` | layerMultiSelect | Vector layers included in this search group. |
