---
layout: page
title: Zarr
permalink: /configure/layers/zarr
parent: Layers
grand_parent: Configure
---

# Zarr Layer

Draws one variable of a [Zarr](https://zarr.dev/) (v2 or v3) or [Icechunk](https://icechunk.io/) store on the 2D map. The browser reads the store directly, with no tile server in between, and colors it with WebGL2. Zarr layers are not drawn on the globe.

The variable must be on a regular grid whose x and y (or longitude and latitude) coordinates are one-dimensional. Swath data on a curvilinear grid has to be regridded first. For large grids, use a multiscale pyramid: a store without one is read at full resolution at every zoom.

A store on another host must allow requests from the MMGIS site through CORS.

## Core

#### Layer Name

_type:_ string  
The unique display name and identifier of the layer. It must be unique and contain no special characters.

#### Store URL

_type:_ string  
The root of a Zarr store, or an Icechunk repository whose URL ends in `.icechunk`. If the path is relative, it will be relative to the mission's directory.

#### Initial Opacity

_type:_ float  
A value from 0 to 1 of the layer's initial opacity. 1 is fully opaque.

#### Variable

_type:_ string  
The name of the array in the store to draw.

#### Selectors

_type:_ JSON  
The index to draw along each dimension that is not x or y, such as `{"time": 0, "depth": 4}`. Dimensions left out use index 0.

#### Minimum Value and Maximum Value

_type:_ float  
The data values drawn with the first and last color of the colormap. These are real values, after the variable's `scale_factor` and `add_offset` are applied.

#### Colormap

_type:_ enum  
The colors to draw the values with. Names ending in `_r` are reversed.

#### Log Scale

_type:_ boolean  
Spreads the colormap over the logarithm of the values. For positive data only.

#### Geographic

_type:_ boolean  
Uncheck if the store's grid is in projected units, such as EPSG:3413 meters, rather than degrees. The mission's map must then use that same projection.

## Time

#### Time Enabled

_type:_ boolean  
Has the time bar choose which time of the store is drawn. This needs a slices index.

#### Time Dimension

_type:_ string  
The name of the store's time dimension. Default: `time`

#### Slices Index URL

_type:_ string  
A JSON file giving the date of each index of the time dimension. If the path is relative, it will be relative to the store. Default: `slices.json`

```json
[
  { "i": 0, "time": "2026-01-01T00:00:00Z" },
  { "i": 1, "time": "2026-01-02T00:00:00Z" }
]
```

Times without a UTC offset are read as UTC. The layer shows the entry nearest to the time bar's current time.

## No-Data Values

These are transparent:

- NaN
- the variable's `_FillValue` attribute, or the array's own `fill_value` if there is no such attribute and it is not 0
- values outside the variable's `valid_range`, or `valid_min` and `valid_max`
