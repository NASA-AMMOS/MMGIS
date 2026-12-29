import { test, expect } from '@playwright/test'
import {
    DAY_MS,
    availabilityKeys,
    availabilityYears,
    mergeDays,
    createAvailabilityCache,
    parseUtc,
    clipSpans,
    mergeSpans,
    assignColorSlots,
    middleTruncate,
    coverageTip,
    rowsAt,
} from '../../src/essence/Basics/TimeControl_/TimeCoverage'

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
const day = (iso) => Date.parse(`${iso}T00:00:00Z`)

test.describe('availabilityKeys', () => {
    test('gives the days and months with data in the year', () => {
        const keys = availabilityKeys(
            [
                { t: '2024-03-05T12:00:00Z' },
                { t: '2024-03-06T00:00:00Z', total: 2 },
                { t: '2024-03-07T00:00:00Z', total: 0 },
                { t: 'not a time' },
                null,
            ],
            2024
        )
        expect([...keys].sort()).toEqual([
            '2024-03',
            '2024-03-05',
            '2024-03-06',
        ])
    })

    test('leaves out a reading at the next January 1, which the year query also returns', () => {
        const times = [
            { t: '2024-12-31T06:00:00Z' },
            { t: '2025-01-01T00:00:00Z' },
        ]
        expect(availabilityKeys(times, 2024).has('2025-01-01')).toBe(false)
        expect(availabilityKeys(times, 2025).has('2025-01-01')).toBe(true)
    })

    test('a non-array answer has no data', () => {
        expect(availabilityKeys(null, 2024).size).toBe(0)
    })
})

test.describe('availabilityYears', () => {
    test('gives the UTC years with data', () => {
        const years = availabilityYears([
            { t: '1999-12-31T23:00:00-02:00' }, // 2000 in UTC
            { t: '2003-06-01T00:00:00Z' },
            { t: '2004-06-01T00:00:00Z', total: 0 },
        ])
        expect([...years].sort()).toEqual([2000, 2003])
    })
})

test.describe('mergeDays', () => {
    test('merges consecutive days into spans and counts each day once', () => {
        const merged = mergeDays([
            new Set(['2024-12-30', '2024-12-31', '2025-01-01', '2024-12']),
            // A boundary day in both years' answers is one day
            new Set(['2025-01-01', '2025-01-03', '2025-01']),
        ])
        expect(merged.days).toBe(4)
        expect(merged.spans).toEqual([
            [day('2024-12-30'), day('2025-01-01') + DAY_MS],
            [day('2025-01-03'), day('2025-01-03') + DAY_MS],
        ])
    })

    test('no days, no spans', () => {
        expect(mergeDays([])).toEqual({ spans: [], days: 0 })
    })
})

test.describe('createAvailabilityCache', () => {
    test('is undefined while asking, then the answer, asked once', async () => {
        let asks = 0
        const settled = []
        const cache = createAvailabilityCache({
            onSettle: (key) => settled.push(key),
        })
        const ask = () => {
            asks++
            return Promise.resolve('answer')
        }
        expect(cache.get('a|2024', ask)).toBeUndefined()
        expect(cache.get('a|2024', ask)).toBeUndefined()
        await flush()
        expect(cache.get('a|2024', ask)).toBe('answer')
        expect(asks).toBe(1)
        expect(settled).toEqual(['a|2024'])
    })

    test('a failure is null, not kept as no data: it is asked again after retryMs', async () => {
        let clock = 0
        let fail = true
        const cache = createAvailabilityCache({
            retryMs: 1000,
            now: () => clock,
        })
        const ask = () => (fail ? Promise.reject(new Error('429')) : 'answer')
        cache.get('a|years', ask)
        await flush()
        expect(cache.get('a|years', ask)).toBeNull()
        fail = false
        clock = 999
        expect(cache.get('a|years', ask)).toBeNull() // not yet
        clock = 1000
        expect(cache.get('a|years', ask)).toBeNull() // asking again
        await flush()
        expect(cache.get('a|years', ask)).toBe('answer')
    })

    test('a thrown ask is a failure too', async () => {
        const cache = createAvailabilityCache()
        cache.get('k', () => {
            throw new Error('boom')
        })
        await flush()
        expect(cache.get('k', () => 'x')).toBeNull()
    })

    test('an old answer is asked again and kept until the new one lands', async () => {
        let clock = 0
        let answer = 'old'
        const cache = createAvailabilityCache({ ttlMs: 1000, now: () => clock })
        const ask = () => Promise.resolve(answer)
        cache.get('k', ask)
        await flush()
        answer = 'new'
        clock = 1000
        expect(cache.get('k', ask)).toBe('old')
        expect(cache.get('k', ask)).toBe('old')
        await flush()
        expect(cache.get('k', ask)).toBe('new')
    })

    test('a failed refresh keeps the old answer', async () => {
        let clock = 0
        let fail = false
        const cache = createAvailabilityCache({ ttlMs: 1000, now: () => clock })
        const ask = () => (fail ? Promise.reject(new Error('503')) : 'old')
        cache.get('k', ask)
        await flush()
        fail = true
        clock = 1000
        cache.get('k', ask)
        await flush()
        expect(cache.get('k', ask)).toBe('old')
    })

    test('forget drops a layer\'s answers and discards one still being asked', async () => {
        const cache = createAvailabilityCache()
        let release
        cache.get('a|2024', () => 'a2024')
        cache.get('ab|2024', () => 'ab2024')
        await flush()
        cache.get(
            'a|years',
            () => new Promise((resolve) => (release = resolve))
        )
        await flush()

        cache.forget('a|')
        release('stale')
        await flush()

        // Both of layer a's keys are asked afresh; layer ab is untouched
        expect(cache.get('a|years', () => 'fresh')).toBeUndefined()
        expect(cache.get('a|2024', () => 'a2024 again')).toBeUndefined()
        expect(cache.get('ab|2024', () => 'unused')).toBe('ab2024')
        await flush()
        expect(cache.get('a|years', () => 'unused')).toBe('fresh')
    })

    test('runs at most maxConcurrent asks at once, and skips one forgotten while waiting', async () => {
        const cache = createAvailabilityCache({ maxConcurrent: 2 })
        let running = 0
        let most = 0
        const started = []
        const releases = []
        const ask = (key) => () => {
            started.push(key)
            running++
            most = Math.max(most, running)
            return new Promise((resolve) =>
                releases.push(() => {
                    running--
                    resolve(key)
                })
            )
        }
        ;['a|1', 'b|1', 'c|1', 'd|1'].forEach((key) => cache.get(key, ask(key)))
        await flush()
        expect(started).toEqual(['a|1', 'b|1'])

        cache.forget('c|')
        releases.shift()()
        await flush()
        expect(started).toEqual(['a|1', 'b|1', 'd|1'])

        while (releases.length) {
            releases.shift()()
            await flush()
        }
        expect(most).toBe(2)
        expect(cache.get('d|1', ask('d|1'))).toBe('d|1')
    })
})

test.describe('createAvailabilityCache version', () => {
    test('moves on when an answer is stored or forgotten', async () => {
        const cache = createAvailabilityCache()
        const v0 = cache.version
        cache.get('a|1', () => 1)
        expect(cache.version).toBe(v0)
        await flush()
        const v1 = cache.version
        expect(v1).toBeGreaterThan(v0)
        cache.get('a|1', () => 1)
        expect(cache.version).toBe(v1)
        cache.forget('a|')
        expect(cache.version).toBeGreaterThan(v1)
    })
})

test.describe('parseUtc', () => {
    test('reads a time without a zone as UTC', () => {
        expect(parseUtc('2024-03-05T06:07:08')).toBe(
            Date.UTC(2024, 2, 5, 6, 7, 8)
        )
        expect(parseUtc('2024-03-05 06:07')).toBe(Date.UTC(2024, 2, 5, 6, 7))
        expect(parseUtc('2024-03-05')).toBe(Date.UTC(2024, 2, 5))
    })
    test('keeps a zone it is given', () => {
        expect(parseUtc('2024-03-05T06:00:00-08:00')).toBe(
            Date.UTC(2024, 2, 5, 14)
        )
        expect(parseUtc('2024-03-05T06:00:00Z')).toBe(Date.UTC(2024, 2, 5, 6))
    })
    test('is NaN for no time', () => {
        expect(parseUtc(undefined)).toBeNaN()
        expect(parseUtc('')).toBeNaN()
        expect(parseUtc('soon')).toBeNaN()
    })
})

test.describe('clipSpans', () => {
    test('counts only the days in the window', () => {
        const spans = [
            [day('2024-01-02'), day('2024-01-05')],
            [day('2024-01-10'), day('2024-12-31')],
        ]
        const clipped = clipSpans(
            spans,
            day('2024-01-01'),
            day('2024-01-20') + 3600000
        )
        expect(clipped.spans).toEqual([
            [day('2024-01-02'), day('2024-01-05')],
            [day('2024-01-10'), day('2024-01-21')],
        ])
        expect(clipped.days).toBe(14)
    })
    test('keeps the day a zero-length window is in', () => {
        const at = day('2024-01-03') + 5000
        expect(
            clipSpans([[day('2024-01-03'), day('2024-01-04')]], at, at).days
        ).toBe(1)
    })
})

test.describe('mergeSpans', () => {
    test('joins overlapping and touching spans across lists', () => {
        expect(
            mergeSpans([
                [
                    [5, 8],
                    [20, 30],
                ],
                [
                    [1, 5],
                    [25, 40],
                ],
                undefined,
                [[50, 60]],
            ])
        ).toEqual([
            [1, 8],
            [20, 40],
            [50, 60],
        ])
    })
})

test.describe('assignColorSlots', () => {
    test('gives on layers different colors, whatever is off', () => {
        const remembered = new Map()
        const slots = assignColorSlots(['a', 'b', 'c', 'd'], remembered, 6)
        expect(new Set(slots.values()).size).toBe(4)
    })
    test('keeps a layer\'s color while others are toggled', () => {
        const remembered = new Map()
        const first = assignColorSlots(['a', 'b', 'c'], remembered, 6)
        const later = assignColorSlots(['c', 'd'], remembered, 6)
        expect(later.get('c')).toBe(first.get('c'))
        expect(later.get('d')).not.toBe(later.get('c'))
        const again = assignColorSlots(['a', 'c', 'd'], remembered, 6)
        expect(again.get('a')).toBe(first.get('a'))
    })
    test('shares colors evenly once there are more layers than colors', () => {
        const slots = assignColorSlots(
            ['a', 'b', 'c', 'd', 'e'],
            new Map(),
            2
        )
        const counts = [0, 0]
        slots.forEach((s) => counts[s]++)
        expect(counts.sort()).toEqual([2, 3])
    })
    test('gives a remembered color to whoever had it first', () => {
        const remembered = new Map([
            ['a', 0],
            ['b', 0],
        ])
        const slots = assignColorSlots(['a', 'b'], remembered, 6)
        expect(slots.get('a')).toBe(0)
        expect(slots.get('b')).not.toBe(0)
    })
})

test.describe('middleTruncate', () => {
    test('keeps both ends of a long name', () => {
        expect(middleTruncate('Mastcam left eye mosaics', 11)).toBe(
            'Mastc\u2026saics'
        )
        expect(middleTruncate('Short', 11)).toBe('Short')
    })
})

test.describe('coverageTip', () => {
    const base = { label: 'L', spans: [], approxSpans: [], days: 0 }
    test('names the days, gaps and zone', () => {
        expect(
            coverageTip({
                ...base,
                kind: 'exact',
                spans: [
                    [day('2024-01-02'), day('2024-01-04')],
                    [day('2024-01-10'), day('2024-01-11')],
                ],
                days: 3,
            })
        ).toBe('L · 2024-01-02 → 2024-01-10 UTC · 3 days · 1 gap')
    })
    test('says when the resolution is a day', () => {
        expect(
            coverageTip(
                {
                    ...base,
                    kind: 'exact',
                    spans: [[day('2024-01-02'), day('2024-01-03')]],
                    days: 1,
                },
                { dayLevel: true }
            )
        ).toBe('L · 2024-01-02 → 2024-01-02 UTC · 1 day · day resolution')
    })
    test('tells an advertised range, a failure and no information apart', () => {
        expect(
            coverageTip({
                ...base,
                kind: 'approx',
                approxSpans: [[day('2024-01-01'), day('2024-02-01')]],
            })
        ).toContain('advertised range')
        expect(coverageTip({ ...base, kind: 'exact', failed: true })).toContain(
            'retrying'
        )
        expect(coverageTip({ ...base, kind: 'unknown' })).toContain(
            'no coverage information'
        )
        expect(coverageTip({ ...base, kind: 'exact' })).toBe(
            'L · no data in this window'
        )
    })
    test('lists the layers of a shared lane', () => {
        expect(
            coverageTip({
                kind: 'more',
                members: [
                    { ...base, label: 'A', kind: 'exact' },
                    { ...base, label: 'B', kind: 'unknown' },
                ],
            }).split('\n')
        ).toHaveLength(2)
    })
})

test.describe('rowsAt', () => {
    test('says which layers have data at a time, a shared lane\'s each', () => {
        const a = {
            label: 'A',
            kind: 'exact',
            spans: [[10, 20]],
            approxSpans: [],
        }
        const b = {
            label: 'B',
            kind: 'approx',
            spans: [],
            approxSpans: [[0, 100]],
        }
        const c = { label: 'C', kind: 'unknown', spans: [], approxSpans: [] }
        const states = rowsAt(
            [a, { kind: 'more', members: [b, c] }],
            15
        ).map((r) => `${r.row.label}:${r.state}`)
        expect(states).toEqual(['A:data', 'B:approx', 'C:none'])
        expect(rowsAt([a], 20)[0].state).toBe('none')
    })
})
