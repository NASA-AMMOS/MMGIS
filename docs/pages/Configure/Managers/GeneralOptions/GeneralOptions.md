---
layout: page
title: General Options
permalink: /configure/managers/general-options
parent: Managers
grand_parent: Configure
---

# General Options

The **General Options** page (`configure/src/pages/GeneralOptions/`, SuperAdmin-only) manages site-wide settings stored in the `generaloptions` database table (via `GET /api/configure/getGeneralOptions` and `POST /api/configure/updateGeneralOptions`).

## Configurable Options

- **Landing Page Mission Cards:** Customize mission card titles, descriptions, thumbnails, ordering, and external links shown on the MMGIS landing page.
- **Site-Wide Preferences:** Manage global defaults shared across missions without editing individual mission JSON configs.
