/**
 * Which stored cells cover a tile: index arithmetic with no I/O.
 *
 * Columns are counted from the west and rows in stored order. An axis is
 * `{ min, max, step, ascending, size }`, its extent describing cell edges.
 * A span wider than `maxTexels` is read with a stride, so that a store without
 * a pyramid still fits in a texture.
 */

/** Stride and texel count that bring `cells` within `maxTexels`. */
function decimate(cells, maxTexels) {
  const stride = Math.max(1, Math.ceil(cells / maxTexels))
  return { stride, width: Math.floor(cells / stride) }
}

/** `width` columns from `first`, split where they pass the end of the axis. */
function splitRuns(first, width, stride, size) {
  const runs = []
  let index = first + (stride >> 1)
  while (width > 0) {
    index = ((index % size) + size) % size
    const count = Math.min(width, Math.ceil((size - index) / stride))
    runs.push({ start: index, count })
    index += count * stride
    width -= count
  }
  return runs
}

/** Columns between two longitudes (or projected x), or `null` for none. */
export function columnWindow(lon, { lonWest, lonEast, geographic, maxTexels }) {
  const colOf = (value) => (value - lon.min) / lon.step
  // Only a grid that closes on itself is read across the antimeridian. Taking
  // a regional grid's columns modulo its size would paint copies of it.
  const wraps = geographic && lon.size * lon.step >= 360 - lon.step
  let first
  let end
  if (wraps && lonEast - lonWest >= 360 - lon.step) {
    first = 0
    end = lon.size
  } else if (wraps) {
    // Left unclamped: the shader folds longitude back into this window.
    first = Math.floor(colOf(lonWest))
    end = Math.ceil(colOf(lonEast))
  } else {
    // Longitudes repeat every 360 degrees, so a grid stored at 350E also lies
    // at 10W. Projected units do not repeat.
    const turnMin = geographic ? Math.ceil((lon.min - lonEast) / 360) : 0
    const turnMax = geographic ? Math.floor((lon.max - lonWest) / 360) : 0
    first = lon.size
    end = 0
    for (let turn = turnMin; turn <= turnMax; turn++) {
      const from = Math.max(0, Math.floor(colOf(lonWest + turn * 360)))
      const to = Math.min(lon.size, Math.ceil(colOf(lonEast + turn * 360)))
      if (to <= from) continue
      first = Math.min(first, from)
      end = Math.max(end, to)
    }
  }
  if (end <= first) return null
  const { stride, width } = decimate(end - first, maxTexels)
  return {
    runs: splitRuns(first, width, stride, lon.size),
    stride,
    width,
    west: lon.min + first * lon.step,
    east: lon.min + end * lon.step,
  }
}

/** Rows between two latitudes (or projected y), or `null` for none. */
export function rowWindow(lat, { latSouth, latNorth, maxTexels }) {
  const rowOf = (value) =>
    lat.ascending ? (value - lat.min) / lat.step : (lat.max - value) / lat.step
  const first = Math.max(0, Math.floor(rowOf(lat.ascending ? latSouth : latNorth)))
  const end = Math.min(lat.size, Math.ceil(rowOf(lat.ascending ? latNorth : latSouth)))
  if (end <= first) return null
  const { stride, width } = decimate(end - first, maxTexels)
  const edge = (row) => (lat.ascending ? lat.min + row * lat.step : lat.max - row * lat.step)
  return {
    start: first + (stride >> 1),
    stride,
    height: width,
    south: Math.min(edge(first), edge(end)),
    north: Math.max(edge(first), edge(end)),
  }
}

/** Stored `[start, stop, step]` of a run of columns counted from the west. */
export function storedColumns(lon, { start, count }, stride) {
  const last = start + (count - 1) * stride
  return lon.ascending
    ? [start, last + 1, stride]
    : [lon.size - 1 - last, lon.size - start, stride]
}

/**
 * Tile rows the CRS's world covers, given its pixel bounds. Rows start at 0 for
 * Web Mercator, but at whatever the origin gives for a custom CRS: the
 * reference Lunar South Pole mission lies entirely in negative rows.
 */
export function worldRows(worldPx, tileSize) {
  const min = worldPx?.min.y
  const max = worldPx?.max.y
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [-Infinity, Infinity]
  // Rounding error in the bounds must not add a row beyond the world's edge.
  return [Math.floor(min / tileSize + 1e-6), Math.ceil(max / tileSize - 1e-6)]
}
