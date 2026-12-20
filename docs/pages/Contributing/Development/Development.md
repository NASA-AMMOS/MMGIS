---
title: Development
slug: contributing/development
sidebar:
  order: 1
description: "New tools are automatically found and included on start. You can also scaffold any plugin type (tool, backend, component, interaction, layertype, or..."
---

Developer guide for setting up a local MMGIS development environment and building tools, backend modules, and external plugins.

**Contents**

- [Developing A New Tool](#developing-a-new-tool)
  - [Setup](#setup)
  - [Developing](#developing)
    - [Overview](#overview)
- [Developing A New Backend](#developing-a-new-backend)
  - [Setup](#setup-1)
  - [Developing](#developing-1)
    - [Overview](#overview-1)
    - [Template Walkthrough](#template-walkthrough)

---

## Developing A New Tool

### Setup

New tools are automatically found and included on start. You can also scaffold any plugin type (`tool`, `backend`, `component`, `interaction`, `layertype`, or `layerattachment`) with `npm run plugins -- create <type> <Name> --container <container>`.

1. Go to `plugins/core/tools/` (or an external container `plugins/<container>/tools/`)

   1. Create a new directory here with the name of your new tool
   1. Create `[Your Tool's Name]Tool.js` (see tool template in `plugins/README.md`)
   1. Add a `plugin.json` file so that MMGIS can find it. Do look at the existing tools' `plugin.json` (for example `plugins/core/tools/Measure/plugin.json`), and note that `type` is required and `paths` are relative to the plugin directory:

   ```json
   {
        "name": "{toolName}",
        "type": "tool",
        "tier": "core",
        "defaultIcon": "a material design icon https://pictogrammers.com/library/mdi/ identifier",
        "description": "A quick description of the tool's capabilities.",
        "descriptionFull": {
            "title": "A longer description of the tool's capabilities.",
            "example": {
                "A example object of the configuration variables the tool accepts": "value"
            }
        },
        "hasVars": true,
        "toolbarPriority": 3,
        "paths": {
            "{toolName}Tool": "./{toolName}Tool"
        },
        "expandable": false
    }
   ```

1. Restart the server with `npm start`

1. Use the `/configure` page to enable the tool in your development environment

### Developing

#### Overview

Ideally all the code for a tool will be in its `[Tool's Name]Tool.js` and built off of the template in `plugins/README.md`.

- All tools must return an object with `make` and `destroy` functions.
  - `make` is called when the user clicks on the tool's icon while `destroy` is called when the user clicks on any other tool's icon.
- Tools should work independently of one another.
- Tools should only change the `#tools` div or something in the viewer, map and/or globe.
- Use `width` or `height` entries to set the tool div's dimensions.

## Developing A New Backend

### Setup

New backends are automatically found and included on start.

1. Go to `plugins/core/backend/`
   1. Create a new directory here with the name of your new backend
   1. Create `plugin.js` with lifecycle hooks (see backend template in `plugins/README.md`)
   1. Create a `plugin.json` with metadata
   1. Edit `plugin.js` based on the development guide below
1. Restart the server with `npm start`

### Developing

#### Overview

All the code for a backend must stay in its `plugins/core/backend/[name]` directory.

- Backends should work independently of one another.
- Use the existing backends as a reference point.

#### Template Walkthrough

```javascript
const router = require("./routes/your_router");
```

Write scripts within you backend directory and import them. Most backends follow the directory structure:

- plugins/core/backend/[name]
  - models/
  - routes/
  - plugin.json
  - plugin.js

```
let setup = {
  //Once the app initializes
  onceInit: s => {},
  //Once the server starts
  onceStarted: s => {},
  //Once all tables sync
  onceSynced: s => {},
  envs: [{ name: "ENV_VAR", description: "", required: false, private: false }]
};
```

onceInit() is called immediately on `npm start`
onceStarted() is called once the http server starts up
onceSynced() is called once all table are created/has their existence verified.

The `s` parameter is an object containing the app and middleware. A common form to attach an API within a `plugin.js` is to fill `onceInit()` with:

```javascript
onceInit: (s) => {
  s.app.use(
    s.ROOT_PATH + "/api/example",
    s.ensureUser({ forbid: true }),
    s.checkHeadersCodeInjection,
    s.setContentType,
    s.registerRouter("/api/example", importedRouter)
  );
};
```

Every route in `importedRouter` must declare the permission it needs with `s.authorize(...)`, for example `router.get("/:mission", s.authorize("mission.view", s.resolvers.mission("params.mission")), handler)`. See [Backend Permissions](/MMGIS/contributing/permissions) for how to choose a capability and resolver.

`envs` help document which environment values the backend uses and logs errors if required environment variables aren't set. Variables that end with `_HOST` are for URLs and upon start up they'll be pinged and there status will be logged.

Please refer to the existing backend directories for further examples.
