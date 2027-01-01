// Utility functions for parsing and handling coordinate reference systems

/**
 * Parse a TileMatrixSet response from TiTiler and extract CRS information
 * for MMGIS projection configuration
 * @param {Object} tileMatrixSet - TileMatrixSet object from TiTiler API
 * @returns {Object|null} Projection configuration object or null if parsing fails
 */
export function parseTileMatrixSetCRS(tileMatrixSet) {
  try {
    const id = tileMatrixSet.id;
    const crs = tileMatrixSet.crs;

    // Default mappings for common tilematrixsets that may not have CRS information
    const defaultMappings = {
      WebMercatorQuad: {
        epsg: "EPSG:3857",
        proj: "+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +wktext +no_defs",
        bounds: [-20037508.34, -20037508.34, 20037508.34, 20037508.34],
        planetRadius: 6378137,
      },
      WGS1984Quad: {
        epsg: "EPSG:4326",
        proj: "+proj=longlat +datum=WGS84 +no_defs",
        bounds: [-180, -90, 180, 90],
        planetRadius: 6378137,
      },
      WorldCRS84Quad: {
        epsg: "EPSG:4326",
        proj: "+proj=longlat +datum=WGS84 +no_defs",
        bounds: [-180, -90, 180, 90],
        planetRadius: 6378137,
      },
      WorldMercatorWGS84Quad: {
        epsg: "EPSG:3395",
        proj: "+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
        bounds: [-20037508.34, -20048966.1, 20037508.34, 20048966.1],
        planetRadius: 6378137,
      },
      UPSArcticWGS84Quad: {
        epsg: "EPSG:5041",
        proj: "+proj=stere +lat_0=90 +lat_ts=90 +lon_0=0 +k=0.994 +x_0=2000000 +y_0=2000000 +datum=WGS84 +units=m +no_defs",
        bounds: [-4194304, -4194304, 4194304, 4194304],
        planetRadius: 6378137,
      },
      UPSAntarcticWGS84Quad: {
        epsg: "EPSG:5042",
        proj: "+proj=stere +lat_0=-90 +lat_ts=-90 +lon_0=0 +k=0.994 +x_0=2000000 +y_0=2000000 +datum=WGS84 +units=m +no_defs",
        bounds: [-4194304, -4194304, 4194304, 4194304],
        planetRadius: 6378137,
      },
      EarthSeaIceNorthPolarOgraphic: {
        epsg: "EPSG:3413",
        proj: "+proj=stere +lat_0=90 +lat_ts=70 +lon_0=-45 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
        bounds: [-3314693.24, -3314693.24, 3314693.24, 3314693.24],
        planetRadius: 6378137,
      },
      EarthSeaIceNorthPolarGIBSOgraphic: {
        epsg: "EPSG:3413",
        proj: "+proj=stere +lat_0=90 +lat_ts=70 +lon_0=-45 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
        bounds: [-4194304, -4194304, 4194304, 4194304],
        planetRadius: 6378137,
      },
    };

    // Check if we have a default mapping for this tilematrixset
    if (defaultMappings[id]) {
      const defaultConfig = defaultMappings[id];
      const firstMatrix = tileMatrixSet.tileMatrices[0];

      return {
        epsg: defaultConfig.epsg,
        proj: defaultConfig.proj,
        bounds: defaultConfig.bounds,
        origin: firstMatrix.pointOfOrigin || [
          defaultConfig.bounds[0],
          defaultConfig.bounds[3],
        ],
        reszoomlevel: 0,
        resunitsperpixel: firstMatrix.cellSize,
        planetRadius: defaultConfig.planetRadius,
      };
    }

    // If no CRS information, try to infer from the ID for planetary bodies
    if (!crs) {
      // Default to Earth values if no CRS
      const earthRadius = 6378137;
      const firstMatrix = tileMatrixSet.tileMatrices[0];

      // Basic inference based on common naming patterns
      if (
        id.toLowerCase().includes("geographic") ||
        id.toLowerCase().includes("longlat")
      ) {
        return {
          epsg: `CUSTOM:${id}`,
          proj: `+proj=longlat +a=${earthRadius} +b=${earthRadius} +units=deg +no_defs`,
          bounds: [-180, -90, 180, 90],
          origin: firstMatrix.pointOfOrigin || [-180, 90],
          reszoomlevel: 0,
          resunitsperpixel: firstMatrix.cellSize,
          planetRadius: earthRadius,
        };
      } else if (id.toLowerCase().includes("mercator")) {
        return {
          epsg: `CUSTOM:${id}`,
          proj: `+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +a=${earthRadius} +b=${earthRadius} +units=m +no_defs`,
          bounds: [-20037508.34, -20037508.34, 20037508.34, 20037508.34],
          origin: firstMatrix.pointOfOrigin || [-20037508.34, 20037508.34],
          reszoomlevel: 0,
          resunitsperpixel: firstMatrix.cellSize,
          planetRadius: earthRadius,
        };
      }

      // Default fallback to geographic
      return {
        epsg: `CUSTOM:${id}`,
        proj: `+proj=longlat +a=${earthRadius} +b=${earthRadius} +units=deg +no_defs`,
        bounds: [-180, -90, 180, 90],
        origin: firstMatrix.pointOfOrigin || [-180, 90],
        reszoomlevel: 0,
        resunitsperpixel: firstMatrix.cellSize,
        planetRadius: earthRadius,
      };
    }

    // CRS parsing logic for planetary tilematrixsets (WKT2 definitions)
    const { a: planetRadius, b: minorRadius } = parseEllipsoid(crs);
    const ellps = `+a=${planetRadius} +b=${minorRadius}`;
    const sphere = `+a=${planetRadius} +b=${planetRadius}`;
    const epsgCode = `PLANETARY:${id}`;

    // A projected WKT embeds its geographic base (BASEGEOGCRS), so the CRS
    // type must be read from the root keyword only.
    const isProjected = /^\s*PROJ(CRS|CS)\s*\[/.test(crs);
    const isGeographic =
      !isProjected &&
      (/^\s*GEO[GD](CRS|CS)\s*\[/.test(crs) ||
        crs.includes("geodetic") ||
        id.toLowerCase().includes("geographic"));

    const method = (crs.match(/METHOD\["([^"]+)"/) || [])[1] || "";
    const param = (name, fallback) => {
      const m = crs.match(
        new RegExp(`PARAMETER\\["${name}",\\s*(-?[0-9.eE+-]+)`, "i")
      );
      return m ? parseFloat(m[1]) : fallback;
    };
    const lon0 = param("Longitude of (?:natural )?origin", 0);
    const k = param("Scale factor at natural origin", 1);
    const offsets = `+x_0=${param("False easting", 0)} +y_0=${param(
      "False northing",
      0
    )}`;

    let proj4String = "";
    if (isGeographic) {
      proj4String = `+proj=longlat ${ellps} +units=deg +no_defs`;
    } else if (/Pseudo.?Mercator/i.test(method)) {
      proj4String = `+proj=merc +lon_0=${lon0} +k=1 ${offsets} ${sphere} +units=m +no_defs`;
    } else if (/Mercator/i.test(method)) {
      proj4String = `+proj=merc +lon_0=${lon0} +k=${k} ${offsets} ${ellps} +units=m +no_defs`;
    } else if (/Polar Stereographic \(variant B\)/i.test(method)) {
      const latTs = param("Latitude of standard parallel", 90);
      proj4String = `+proj=stere +lat_0=${
        latTs < 0 ? -90 : 90
      } +lat_ts=${latTs} +lon_0=${lon0} ${offsets} ${ellps} +units=m +no_defs`;
    } else if (/Stereographic/i.test(method)) {
      const lat0 = param(
        "Latitude of natural origin",
        /South/i.test(crs) ? -90 : 90
      );
      proj4String = `+proj=stere +lat_0=${lat0} +lon_0=${lon0} +k=${k} ${offsets} ${ellps} +units=m +no_defs`;
    } else if (/Equidistant Cylindrical/i.test(method)) {
      const latTs = param("Latitude of 1st standard parallel", 0);
      proj4String = `+proj=eqc +lat_ts=${latTs} +lon_0=${lon0} ${offsets} ${ellps} +units=m +no_defs`;
    } else {
      // Unknown projection method: default to Mercator
      proj4String = `+proj=merc +lon_0=${lon0} +k=${k} ${offsets} ${ellps} +units=m +no_defs`;
    }

    // Bounds are the extent of the coarsest tile matrix, measured from its
    // point of origin (which is not centered when false offsets are in use).
    const firstMatrix = tileMatrixSet.tileMatrices[0];
    const origin = firstMatrix.pointOfOrigin;
    const cellSize = firstMatrix.cellSize;
    const width = cellSize * firstMatrix.tileWidth * firstMatrix.matrixWidth;
    const height =
      cellSize *
      (firstMatrix.tileHeight || firstMatrix.tileWidth) *
      firstMatrix.matrixHeight;
    const bounds =
      firstMatrix.cornerOfOrigin === "bottomLeft"
        ? [origin[0], origin[1], origin[0] + width, origin[1] + height]
        : [origin[0], origin[1] - height, origin[0] + width, origin[1]];

    return {
      epsg: epsgCode,
      proj: proj4String,
      bounds: bounds,
      origin: origin,
      reszoomlevel: 0,
      resunitsperpixel: cellSize,
      planetRadius: planetRadius,
    };
  } catch (error) {
    console.error("Error parsing TileMatrixSet CRS:", error);
    return null;
  }
}

// Semi-major and semi-minor radii (meters) from a WKT ELLIPSOID/SPHEROID node
function parseEllipsoid(crs) {
  const m = crs.match(
    /(?:ELLIPSOID|SPHEROID)\["[^"]*",\s*([0-9.eE+-]+)(?:,\s*([0-9.eE+-]+))?/
  );
  const a = m ? parseFloat(m[1]) : 6378137; // Default to Earth radius
  const rf = m && m[2] ? parseFloat(m[2]) : 0;
  return { a, b: rf > 0 ? a * (1 - 1 / rf) : a };
}
