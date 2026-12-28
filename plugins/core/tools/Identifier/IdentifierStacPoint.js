/**
 * IdentifierStacPoint.js
 *
 * Turns a TiTiler-pgSTAC point response into the hover readout's rows.
 *
 * titiler-pgstac>=3 answers { assets: [{ name: 'collection/item', values,
 * band_names }] }, with items in the search order the map's mosaic uses
 * (newest first). The mosaic (rio-tiler's default FirstMethod) fills each
 * band of each pixel from the first item with data in that band, so the
 * readout does the same: one row per band, from the item that supplies it.
 * Items under it (often near-identical forecasts of the same day) are left
 * out. This matches the drawn pixel when the layer's Query Bands are its
 * Tile Bands; when they differ, no point query can match the render.
 */

const hasData = (v) => v != null && !Number.isNaN(v)

/**
 * Rows of [label, [value], [bandName], bandIndex], one per band, in band
 * order. A band no item has data for keeps its row, with a null value
 * ("no data"), so rows stay in band order. With no item having data at all,
 * a lone ['', [null], null] row. Null when the response isn't a STAC point
 * reading.
 */
export function stacPointRows(json) {
    if (!json || !Array.isArray(json.assets)) return null

    const withData = json.assets.filter((a) =>
        (a?.values || []).some(hasData)
    )
    if (!withData.length) return [['', [null], null]] // shown as a lone "no data"

    const bandNames = withData[0].band_names || []
    const rows = bandNames.map((bandName, idx) => {
        const src =
            withData.find((a) => hasData(a.values?.[idx])) || withData[0]
        const itemName = (src.name || '').split('/').pop()
        return [
            `${itemName} - ${bandName}`,
            [src.values?.[idx] ?? null],
            [bandName],
            idx,
        ]
    })
    return rows.length ? rows : [['', [null], null]]
}
