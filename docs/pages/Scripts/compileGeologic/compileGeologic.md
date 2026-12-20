---
title: compileGeologic.js
slug: scripts/compile-geologic
sidebar:
  order: 7
description: "Compile FGDC geologic patterns, linework, and symbols into geologic.json and PNG assets for DrawTool."
---

`auxiliary/compileGeologic/compileGeologic.js` processes PNG and SVG assets in `/patterns`, `/linework`, and `/symbols` to generate `geologic.json` and PNG icons for MMGIS's DrawTool.

## Usage

```bash
node compileGeologic.js
```

## Behavior

- Outputs `geologic.json` for inclusion in DrawTool's scripts.
- Writes processed PNG assets into `/public/images/geologic`, converting SVGs to PNGs.
- Names output files using `FGDC-{P|L|S}-{code}-{color}`.
- Populates descriptions in `geologic.json` when a matching `{filename}.desc` ASCII file is present.
