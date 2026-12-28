import { test, expect } from '@playwright/test'
import {
    DAY_MS,
    availabilityKeys,
    availabilityYears,
    mergeDays,
    createAvailabilityCache,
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
