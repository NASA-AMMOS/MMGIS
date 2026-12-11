import React, { useEffect, useRef, useState } from 'react'

import L_ from '@basics/Layers_/Layers_'
import { buildTiTilerQueryParams, getAppBaseUrl } from '@basics/Layers_/LayerUtils'

import { MINERALS, mineralExpression, summarizeMask } from './mineralQuery.mjs'

const initialThresholds = [50, 20, 5, 15]
const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

export default function MineralQueryPanel({ map }) {
    const [combine, setCombine] = useState('AND')
    const [rules, setRules] = useState(() => MINERALS.map(({ band }, i) => ({
        band, operator: '>', threshold: initialThresholds[i], enabled: band !== 1,
    })))
    const [status, setStatus] = useState('Set thresholds and apply them to the model predictions.')
    const [busy, setBusy] = useState(false)
    const active = useRef(null)
    const overlay = useRef(null)
    const imageUrl = useRef(null)
    const layers = MINERALS.map(({ band }) => L_.layers.dataFlat.find((layer) =>
        layer.url === 'COG:Data/minerals.tif' && layer.cogBands?.[0] === band
    ))
    const ranges = layers.map((layer) => [layer?.cogMin, layer?.cogMax])
    const available = ranges.every(([min, max]) => Number.isFinite(min) && Number.isFinite(max) && max > min)

    useEffect(() => () => {
        active.current?.abort()
        overlay.current?.remove()
        if (imageUrl.current) URL.revokeObjectURL(imageUrl.current)
    }, [])

    function update(band, changes) {
        setRules((rules) => rules.map((rule) => rule.band === band ? { ...rule, ...changes } : rule))
    }

    async function apply(event) {
        event.preventDefault()
        active.current?.abort()
        const request = new AbortController()
        active.current = request
        setBusy(true)
        setStatus('Evaluating the mineral thresholds…')
        let nextUrl
        try {
            const layer = layers[0]
            const source = L_.getUrl(layer.type, layer.url, layer)
            const expression = mineralExpression(rules, ranges, combine)
            const query = new URLSearchParams({ url: source, max_size: '720', return_mask: 'false' })
            const render = buildTiTilerQueryParams({
                currentCogExpression: expression, cogTransform: true, cogMin: 0, cogMax: 255,
            })
            const response = await fetch(`${getAppBaseUrl()}/titiler/cog/preview.png?${query}&${render}`, {
                signal: request.signal,
            })
            if (!response.ok) throw new Error('TiTiler could not render the mineral composite.')
            nextUrl = URL.createObjectURL(await response.blob())
            const image = new Image()
            image.src = nextUrl
            await image.decode()
            if (request.signal.aborted) return
            if (image.width !== 720 || image.height !== 280) throw new Error('Unexpected LunarFM grid size.')
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const ctx = canvas.getContext('2d')
            ctx.drawImage(image, 0, 0)
            const { count, area } = summarizeMask(ctx.getImageData(0, 0, image.width, image.height).data,
                image.width, image.height)
            overlay.current?.remove()
            if (imageUrl.current) URL.revokeObjectURL(imageUrl.current)
            overlay.current = window.L.imageOverlay(nextUrl, [[-70, -180], [70, 180]], {
                interactive: false,
                className: 'lunarSimilarityTool_prediction',
            }).addTo(map)
            imageUrl.current = nextUrl
            nextUrl = null
            setStatus(`${numberFormat.format(count)} matching chips · ${numberFormat.format(area)} km² of lunar surface`)
        } catch (error) {
            if (!request.signal.aborted) setStatus(error.message)
        } finally {
            if (nextUrl) URL.revokeObjectURL(nextUrl)
            if (!request.signal.aborted) setBusy(false)
        }
    }

    if (!available) return <p role='status'>The four LunarFM mineral bands are not configured for this mission.</p>

    return (
        <form className='lunarSimilarityTool_minerals' onSubmit={apply}>
            <p>Filter mineral estimates. RGB brightness shows FeO, MgO and Al₂O₃, respectively. Non-matches are transparent.</p>
            <div className='lunarSimilarityTool_controls'>
                <label>
                    Combine active filters
                    <select value={combine} onChange={(e) => setCombine(e.target.value)} disabled={busy}>
                        <option value='AND'>AND · all</option>
                        <option value='OR'>OR · any</option>
                    </select>
                </label>
                <button type='submit' disabled={busy}>Apply query</button>
            </div>
            {MINERALS.map(({ label, band, color, unit }, i) => {
                const { enabled, operator, threshold } = rules[i]
                const [, max] = ranges[i]
                return (
                    <fieldset key={band} disabled={busy}>
                        <legend>
                            <label><input type='checkbox' checked={enabled}
                                onChange={(e) => update(band, { enabled: e.target.checked })} /> {label} {color && `(${color})`}</label>
                        </legend>
                        <select aria-label={`${label} comparison`} value={operator} disabled={!enabled}
                            onChange={(e) => update(band, { operator: e.target.value })}>
                            <option value='>'>&gt;</option>
                            <option value='<'>&lt;</option>
                        </select>
                        <input aria-label={`${label} threshold`} type='range' min='0' max={Math.ceil(max * 2)} step='0.1'
                            value={threshold} disabled={!enabled}
                            onChange={(e) => update(band, { threshold: Number(e.target.value) })} />
                        <output>{threshold} {unit}</output>
                    </fieldset>
                )
            })}
            <p role='status'>{status}</p>
        </form>
    )
}
