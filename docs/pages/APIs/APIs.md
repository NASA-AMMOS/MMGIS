---
title: APIs
slug: apis
sidebar:
  order: 4
description: "MMGIS HTTP REST APIs (Configure, Backend, GeoDatasets), OpenAPI specification, and client-side JavaScript API."
---

Programmatic interfaces for administering MMGIS, querying geospatial data, and embedding or scripting the web client.

| API Reference | Scope |
| --- | --- |
| [Configure REST API](/MMGIS/apis/configure/) | Mission lifecycle, versioned config upsert/validate, clone, rename, and General Options endpoints. |
| [Backend API](/MMGIS/apis/backend/) | Authentication, datasets, shortener, SPICE/GDAL utils, STAC proxy, and system health endpoints. |
| [GeoDatasets API](/MMGIS/apis/geodatasets/) | Spatial intersection, aggregation, search, validation, and feature retrieval on PostGIS GeoDatasets. |
| [JavaScript API](/MMGIS/apis/javascript/) | Client-side `mmgisAPI` hooks and utilities for embedded maps and custom tools. |

:::note[OpenAPI & Interactive Swagger]
The machine-readable OpenAPI 3.0 spec lives in `docs/mmgis-openapi.json` and is served live at `/api/docs` on any running MMGIS server.
:::
