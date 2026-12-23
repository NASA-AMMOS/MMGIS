---
title: compileGeologic.js
slug: scripts/compile-geologic
sidebar:
  order: 7
description: "Internal developer helper that scans public/images/geologic/patterns/ SVGs into a draft geologic.json index."
---

`auxiliary/compileGeologic/compileGeologic.js` is an internal developer helper that scans SVG pattern files under `public/images/geologic/patterns/` and writes a draft `geologic.json` index in the current working directory.

:::note[Internal Helper]
MMGIS's DrawTool does **not** load `geologic.json` directly — runtime symbology is imported statically from `src/essence/Basics/Layers_/LayerGeologic/{patterns,linework,symbols}.json`. Run this script from inside `auxiliary/compileGeologic/` (its path to `../../public/images/geologic/` is CWD-relative) when regenerating pattern entries for `patterns.json`.
:::

## Usage

```bash
cd auxiliary/compileGeologic
node compileGeologic.js
```
