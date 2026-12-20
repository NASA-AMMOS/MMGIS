---
title: General Options
slug: configure/managers/general-options
description: "The General Options page (configure/src/pages/GeneralOptions/, SuperAdmin-only) manages site-wide settings stored in the generaloptions database table..."
---

The **General Options** page (`configure/src/pages/GeneralOptions/`, SuperAdmin-only) manages site-wide settings stored in the `generaloptions` database table (via `GET /api/configure/getGeneralOptions` and `POST /api/configure/updateGeneralOptions`).

## Configurable Options

- **Landing Page (`landingPage.*`):** Site-wide landing page settings including `theme` (`dark` / `light`, default `dark`), `heading`, `subheading`, `logoUrl`, `backgroundImageUrl`, `hideArchived`, `creditText`, `creditUrl`, and `hideSearch`. *(Per-mission Landing Page Card fields `look.card.*` are configured per mission under the **Home** tab.)*
- **STAC/TiTiler — COG Mosaicking (`stac.*`):** Site-wide mosaic query limits including `mosaicItemLimit` (default `100`), `mosaicScanLimit` (default `10000`), and `mosaicTimeLimit` (default `5` seconds).
