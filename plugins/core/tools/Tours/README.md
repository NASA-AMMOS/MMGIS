# ToursTool

A filterable tour and curated site browser for MMGIS built with React and `@design/components`.

## Features

- **Filterable list**: Search across tour/site names, subtitles, subsite names, and descriptions, plus quick `All | Tours | Sites` filtering.
- **Optional subsites**: Sites with a `subsites` array open with a sticky prev/next stepper, stop selector dropdown, progress bar, and keyboard navigation (`←`, `→`, `Esc`). Sites without `subsites` open cleanly as single curated stops.
- **Curated media & Markdown**: Displays an optional hero image (with click-to-expand lightbox) and sanitized Markdown descriptions.
- **Map & Globe integration**: Smooth `flyTo` (or instant `setView`) on the 2D map, synced with 3D `Globe_.litho.setCenter`, optional numbered map pins with a connecting route polyline, and optional per-stop layer enabling.
- **Deep linking**: Serializes active tour and stop state into MMGIS's `tools=ToursTool$...` URL parameter and provides a one-click Copy Link button.
