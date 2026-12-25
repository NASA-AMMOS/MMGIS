## Tool: Tours

_Guided multi-stop tours and curated site profiles with images and Markdown descriptions._

### Overview

The Tours Tool lets mission curators define a searchable list of sites and multi-stop tours. Selecting a tour opens a detail drawer where users can step through subsites to pan and zoom the map, toggle relevant layers, view curated imagery, and read Markdown notes.

### Interface

- **Filter bar**: Type to filter across tour names, subtitles, subsite names, and descriptions. Use the **All / Tours / Sites** pill to narrow by multi-stop tours or single sites.
- **Tour drawer**: Click any item to slide open its detail view and fly the map to that location. Click the dimmed left edge, **All Tours**, or press `Esc` to return to the list.
- **Subsite stepper**: For multi-stop tours, use the `<` and `>` buttons, the stop dropdown, progress segments, map pins, or keyboard `←` / `→` arrows to step through subsites.
- **Image lightbox**: Click a stop's image to view it enlarged.
- **Copy Link**: Copies a deep link that reopens MMGIS directly at the active tour and stop.

### Configuration

| Variable | Description |
|---|---|
| `width` | Desktop panel width in pixels (default `350`) |
| `flyTo` | Animate map pan/zoom with Leaflet `flyTo` (default `true`) |
| `showMapPins` | Render numbered stop pins and route line on the 2D map (default `true`) |
| `sites` | Array of tour/site objects (`name`, `code`, `subtitle`, `lat`, `lng`, `zoom`, `image`, `imageCaption`, `description`, `layers`, and optional `subsites`) |
