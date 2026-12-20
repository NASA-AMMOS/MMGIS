---
title: geojson2ndgeojson.js
slug: scripts/geojson2ndgeojson
sidebar:
  order: 4
description: "Convert large GeoJSON FeatureCollections into newline-delimited GeoJSON (.ndgeojson) for streaming uploads."
---

`auxiliary/geojson2ndgeojson/geojson2ndgeojson.js` converts large GeoJSON `FeatureCollection` files (500 MB+) into newline-delimited GeoJSON (`.ndgeojson`), placing one feature per line for easier streaming and chunked uploads.

## Example Transformation

Turns `test.geojson`:

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": { "name": "A" },
      "geometry": { "type": "Point", "coordinates": [[137, -4]] }
    },
    {
      "type": "Feature",
      "properties": { "name": "B" },
      "geometry": { "type": "Point", "coordinates": [[136, -4]] }
    }
  ]
}
```

Into `test.ndgeojson`:

```json
{"type":"Feature","properties":{"name":"A"},"geometry":{"type":"Point","coordinates":[[137,-4]]}}
{"type":"Feature","properties":{"name":"B"},"geometry":{"type":"Point","coordinates":[[136,-4]]}}
```

## Usage

```bash
npm install JSONStream
node geojson2ndgeojson.js test.geojson
```
