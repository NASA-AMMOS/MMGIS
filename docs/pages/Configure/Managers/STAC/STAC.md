---
title: STAC
slug: configure/managers/stac
description: "The STAC page (configure/src/pages/STAC/) lets SuperAdmins and Data Admins manage SpatioTemporal Asset Catalog (STAC) collections and items when..."
---

The **STAC** page (`configure/src/pages/STAC/`) lets SuperAdmins and Data Admins manage SpatioTemporal Asset Catalog (STAC) collections and items when `WITH_STAC=true` is enabled.

## What You Can Do

- Browse existing STAC collections and inspect their spatial/temporal extents and item counts.
- Create, update, and delete STAC collections and register COG/raster items backed by `stac-fastapi` and `titiler-pgstac`.
- Reference managed collections in mission layer configurations using the `stac-collection:<collection_id>` URL prefix.

See [Adjacent Servers](/MMGIS/setup/adjacent-servers) for enabling `WITH_STAC`, `WITH_TITILER`, and `WITH_TITILER_PGSTAC`.
