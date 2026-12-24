---
title: Configure REST API
slug: apis/configure
description: "Enables programmatic control over configuration endpoints."
---

HTTP REST endpoints for creating, validating, versioning, cloning, and administering MMGIS mission configurations.

Enables programmatic control over configuration endpoints.

**Root path: `/api/configure`**

**Contents**

- [API Tokens](#api-tokens)
- [Endpoints](#endpoints)
  - [GET /missions](#get-missions)
  - [GET /user-permissions](#get-user-permissions)
  - [GET /export](#get-export)
  - [GET /versions](#get-versions)
  - [GET /get](#get-get)
  - [POST /validate](#post-validate)
  - [POST /upsert](#post-upsert)
  - [POST /addLayer](#post-addlayer)
  - [POST /updateLayer](#post-updatelayer)
  - [POST /removeLayer](#post-removelayer)
  - [POST /updateInitialView](#post-updateinitialview)
  - [POST /add](#post-add)
  - [POST /clone](#post-clone)
  - [POST /rename](#post-rename)
  - [POST /destroy](#post-destroy)
  - [GET /getGeneralOptions](#get-getgeneraloptions)
  - [POST /updateGeneralOptions](#post-updategeneraloptions)
  - [POST /reference-mission/save-to-base](#post-reference-missionsave-to-base)

---

## API Tokens

To use the Configure API through HTTP requests, an API Token must be used for authentication.

1. Login to the configuration page `/configure`
2. Navigate to the "API Tokens" page
3. Set a name and expiration time if desired and click "Generate New Token"
4. Copy the newly generated token (you will not see it in full again)
5. When interacting with the Configure API, use the header `Authorization:Bearer <token>`

---

## Endpoints

### GET /missions

Gets a list of configured missions the caller is permitted to view. _Requires authentication when `SITE_ACCESS=required` (or when `everyone` has no `viewer` grant)._

#### Example

`curl -X GET http://localhost:8889/api/configure/missions`

```javascript
=> {status: "success", missions: ["Mission1", "Mission2"]}
```

---

### GET /user-permissions

Returns the caller's Configure permissions (`role`, `superadmin`, `capabilities`, `missions_managing`, and `missions_layer_editing`) used by the Configure UI.

#### Example

`curl -X GET -H "Authorization:Bearer <token>" http://localhost:8889/api/configure/user-permissions`

---

### GET /export

Exports the latest configuration for each viewable mission.

| Parameter |   Type    | Required | Default | Description |
| :-------: | :-------: | :------: | :-----: | :---------- |
| **mission** | _string_ | false | all viewable missions | Comma-separated mission names |

Auth: Enforces `SITE_ACCESS` and `mission.view`; results are limited to missions the
requester may view.

#### Example

`curl -X GET http://localhost:8889/api/configure/export`

```javascript
=> {
  status: "success",
  missions: [
    {
      mission: "Mission1",
      version: 2,
      config: {},
      createdAt: "2024-01-01T00:00:00.000Z"
    }
  ]
}
```

---

### GET /versions

Gets a list of available versions of a mission's configuration object.

#### Example

`curl -X GET -H "Authorization:Bearer <token>" http://localhost:8889/api/configure/versions?mission=Test`

---

### GET /get

Gets a mission's configuration object. _Requires `mission.view` (authentication required when `SITE_ACCESS=required` or when `everyone` has no `viewer` grant)._

|  Parameter  |   Type    | Required | Default |              Description              |
| :---------: | :-------: | :------: | :-----: | :-----------------------------------: |
| **mission** | _string_  |   true   |   N/A   |             Mission name              |
| **version** | _number_  |  false   | latest  | Version of configuration; requesting a specific version is admin-only |
|  **full**   | _boolean_ |  false   |  false  | Return additional metadata and status |

#### Example

`curl -X GET http://localhost:8889/api/configure/get?mission=Test`

---

### POST /validate

Validates a configuration object and performs no other action.

| Parameter  |   Type   | Required | Default |        Description        |
| :--------: | :------: | :------: | :-----: | :-----------------------: |
| **config** | _object_ |  false   |   N/A   | Full configuration object |

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"config":{}}' http://localhost:8889/api/configure/validate`

---

### POST /upsert

Sets a mission's configuration object. Only complete configuration objects are acceptable and it must pass the internal validation of this endpoint to successfully be upserted. _If an easier-to-use method is desired for updated a mission's configuration object, see the other endpoints below._

|  Parameter  |   Type   | Required | Default |                        Description                        |
| :---------: | :------: | :------: | :-----: | :-------------------------------------------------------: |
| **mission** | _string_ |   true   |   N/A   |                       Mission name                        |
| **config**  | _object_ |  false\* |   N/A   |                 Full configuration object                 |
| **version** | _number_ |  false\* |   N/A   | Set a configuration version number to rollback to instead |

\*At least one of `config` or `version` is required. If `version` matches a saved version of the mission, that version's configuration is used and `config` is ignored. If `version` does not match a saved version, `config` is used instead. If neither supplies a configuration object, the request fails with HTTP 400.

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"mission":"Test", "config":{}}' http://localhost:8889/api/configure/upsert`

---

### POST /addLayer

Adds a single layer to a mission's configuration object. A wrapping helper to `upsert`.

|       Parameter       |        Type         | Required | Default |                                                                  Description                                                                  |
| :-------------------: | :-----------------: | :------: | :-----: | :-------------------------------------------------------------------------------------------------------------------------------------------: |
|      **mission**      |      _string_       |   true   |   N/A   |                                                                 Mission name                                                                  |
|       **layer**       | _object_ or _array_ |   true   |   N/A   | Full new layer configuration object or array of full new layer configuration objects. See browser console-network tab responses for examples. |
|  **placement.path**   |      _string_       |  false   |   ''    |              A path to a header in 'layers' to place the new layer. A simple path ('sublayers' are added). Defaults to no group               |
|  **placement.index**  |      _number_       |  false   |   end   |                       Index in 'layers' (or path) to place the new layer. Out of range placement indices are best fit.                        |
| **forceClientUpdate** |      _boolean_      |  false   |  false  |                                                        Push the change out to clients.                                                        |

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"mission":"Test", "layer":{"name":"", "type":""}}' http://localhost:8889/api/configure/addLayer`

---

### POST /updateLayer

Updates a single layer. Specified layer values are deep merged and overwrite existing values. Layers can be renamed and repositioned.

|       Parameter       |   Type    | Required | Default |                                                    Description                                                     |
| :-------------------: | :-------: | :------: | :-----: | :----------------------------------------------------------------------------------------------------------------: |
|      **mission**      | _string_  |   true   |   N/A   |                                                    Mission name                                                    |
|     **layerUUID**     | _string_  |   true   |   N/A   |                                                  Layer to update                                                   |
|       **layer**       | _object_  |   true   |   N/A   |           A partial layer configuration object. See browser console-network tab responses for examples.            |
|  **placement.path**   | _string_  |  false   |   ''    | A path to a header in 'layers' to place the new layer. A simple path ('sublayers' are added). Defaults to no group |
|  **placement.index**  | _number_  |  false   |   end   |          Index in 'layers' (or path) to place the new layer. Out of range placement indices are best fit.          |
| **forceClientUpdate** | _boolean_ |  false   |  false  |                                          Push the change out to clients.                                           |

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"mission":"Test", "layerUUID":"uuid", "layer":{}}' http://localhost:8889/api/configure/updateLayer`

---

### POST /removeLayer

Removes a single layer from the configuration object.

|       Parameter       |        Type         | Required | Default |                           Description                            |
| :-------------------: | :-----------------: | :------: | :-----: | :--------------------------------------------------------------: |
|      **mission**      |      _string_       |   true   |   N/A   |                           Mission name                           |
|     **layerUUID**     | _string_ or _array_ |   true   |   N/A   | Layer to remove as string or array of layers as string to remove |
| **forceClientUpdate** |      _boolean_      |  false   |  false  |                 Push the change out to clients.                  |

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"mission":"Test", "layerUUID":"name"}' http://localhost:8889/api/configure/removeLayer`

---

### POST /updateInitialView

Updates the initial latitude, longitude, zoom of the map when users first arrive to the site.

|   Parameter   |   Type   | Required | Default  |           Description           |
| :-----------: | :------: | :------: | :------: | :-----------------------------: |
|  **mission**  | _string_ |   true   |   N/A    |          Mission name           |
| **latitude**  | _number_ |  false   | existing | Map latitude center coordinate  |
| **longitude** | _number_ |  false   | existing | Map Longitude center coordinate |
|   **zoom**    | _number_ |  false   | existing |         Map zoom level          |

#### Example

`curl -X POST -H "Authorization:Bearer <token>" -H "Content-Type: application/json" -d '{"mission":"Test", "zoom":12}' http://localhost:8889/api/configure/updateInitialView`

---

### POST /add

Creates a new mission with an initial configuration (requires `mission.create`, SuperAdmin-only).

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **mission** | _string_ | true | New mission name (must not be a reserved name) |
| **config** | _object_ | false | Optional initial configuration object |
| **makedir** | _boolean_ | false | Whether to create `/Missions/<mission>` directory |

---

### POST /clone

Clones an existing mission's configuration into a new mission (requires `mission.create` and `mission.view` on `existingMission`).

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **existingMission** | _string_ | true | Source mission name |
| **cloneMission** | _string_ | true | Target mission name |
| **hasPaths** | _boolean_ | false | When `"true"`, relativizes config asset URLs (`url`, `demtileurl`, `legend`) to `../<existingMission>/` (does not copy files) |

---

### POST /rename

Renames an existing mission and updates its configuration history and folder (requires `mission.manage`, SuperAdmin-only).

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **mission** | _string_ | true | Existing mission name |
| **newName** | _string_ | true | New mission name |

---

### POST /destroy

Removes a mission and its configuration versions from the database and renames `./Missions/<mission>` to `<mission>_deleted_` (or `<mission>_<timestamp>_deleted_` if a target already exists) (requires `mission.manage`, SuperAdmin-only). Use with caution.

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **mission** | _string_ | true | Mission name to remove |

---

### GET /getGeneralOptions

Retrieves site-wide general options (`landingPage.*` and `stac.*` COG mosaicking limits).

---

### POST /updateGeneralOptions

Updates site-wide general options stored in `generaloptions` (requires `options.manage`, SuperAdmin-only).

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **options** | _object_ | true | General options JSON object (`landingPage`, `stac`, etc.) |

---

### POST /reference-mission/save-to-base

Saves a Reference Mission's current configuration back to its base blueprint template under `blueprints/Missions/` (requires `mission.config.edit` on the mission; only available when `NODE_ENV=development`).

| Parameter | Type | Required | Description |
| :-------: | :--: | :------: | :---------- |
| **mission** | _string_ | true | Reference Mission name to save back to its blueprint |
