---
title: compileGeologic.js
slug: scripts/compile-geologic
sidebar:
  order: 7
description: "Compile FGDC geologic patterns, linework, and symbols into geologic.json and PNG assets for DrawTool."
---

`auxiliary/compileGeologic/compileGeologic.js` scans SVG assets under `/public/images/geologic/` (`patterns/`, `linework/`, `symbols/`) and outputs `geologic.json` metadata for MMGIS's DrawTool.

## Usage

```bash
node compileGeologic.js
```

## Behavior

- Reads SVG files organized under `/public/images/geologic/` (`patterns`, `linework`, `symbols`).
- Outputs `geologic.json` indexing the available geologic patterns, linework, and symbols for DrawTool.
- Populates descriptions in `geologic.json` when a matching `.desc` ASCII file is present.
