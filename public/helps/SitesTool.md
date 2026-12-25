## Tool: Sites

_Filterable sites and guided multi-stop tours with images, Markdown descriptions, and optional time navigation._

### Overview

The Sites Tool lets mission curators define a searchable list of single sites and multi-stop tours. Selecting a site or tour opens a detail drawer that pans and zooms the map, optionally toggles layers and sets `TimeControl` to a target timestamp or range, displays curated imagery, and renders Markdown notes.

### Interface

- **Filter bar**: Type to filter across site names, subtitles, subsite names, and descriptions. Use the **All / Tours / Sites** pill to narrow by multi-stop tours or single sites.
- **Detail drawer**: Click any item to slide open its detail view and fly the map to that location. Click the dimmed left edge, **All Sites**, or press `Esc` to return to the list.
- **Subsite stepper**: For multi-stop tours, use the `<` and `>` buttons, the stop dropdown, progress segments, map pins, or keyboard `←` / `→` arrows to step through subsites.
- **Image lightbox**: Click a stop's image to view it enlarged.
- **Copy Link**: Copies a deep link (`?tools=SitesTool$...`) that reopens MMGIS directly at the active site and stop.

### Configuration

| Variable | Description |
|---|---|
| `width` | Desktop panel width in pixels (default `350`) |
| `flyTo` | Animate map pan/zoom with Leaflet `flyTo` (default `true`) |
| `showMapPins` | Render numbered stop pins and route line on the 2D map (default `true`) |
| `sites` | Array of site/tour objects (`name`, `code`, `subtitle`, `lat`, `lng`, `zoom`, `image`, `imageCaption`, `description`, `layers`, `time`, `startTime`, `endTime`, and optional `subsites`) |
