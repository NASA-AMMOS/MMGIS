const NODATA = -9999
const RADIUS_KM = 1737.4
const STEP = 0.5 * Math.PI / 180

export const MINERALS = [
    { label: 'TiO₂', band: 1, color: '', unit: 'WAC units' },
    { label: 'FeO', band: 2, color: 'R', unit: 'wt%' },
    { label: 'MgO', band: 3, color: 'G', unit: 'wt%' },
    { label: 'Al₂O₃', band: 4, color: 'B', unit: 'wt%' },
]

export function mineralExpression(rules, ranges, combine) {
    const clauses = rules.filter(({ enabled }) => enabled).map(({ band, operator, threshold }) => {
        if (!Number.isFinite(threshold) || !['>', '<'].includes(operator)) throw new Error('Invalid threshold.')
        return `(b${band}${operator}${threshold})`
    })
    const valid = MINERALS.map(({ band }) => `(b${band}!=${NODATA})`).join('&')
    const mask = clauses.length ? `${valid}&(${clauses.join(combine === 'OR' ? '|' : '&')})` : valid
    const rgb = ranges.slice(1).map(([min, max], index) => {
        const scaled = `(b${index + 2}-${min})/${max - min}`
        return `255*where(${scaled}<0,0,where(${scaled}>1,1,${scaled}))`
    })
    return [...rgb, `where(${mask},255,0)`].join(';')
}

export function summarizeMask(rgba, width, height) {
    let count = 0
    let area = 0
    for (let row = 0; row < height; row++) {
        let rowCount = 0
        for (let col = 0; col < width; col++) {
            if (rgba[4 * (row * width + col) + 3]) rowCount++
        }
        const north = 70 * Math.PI / 180 - row * STEP
        count += rowCount
        area += rowCount * RADIUS_KM ** 2 * STEP * (Math.sin(north) - Math.sin(north - STEP))
    }
    return { count, area }
}
