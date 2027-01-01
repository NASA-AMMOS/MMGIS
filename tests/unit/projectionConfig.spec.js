import { test, expect } from '@playwright/test';

const fs = require('fs');
const path = require('path');
const proj4 = require('proj4');

const { parseTileMatrixSetCRS } = require('../../configure/src/core/crsUtils');
const { validateProjection } = require('../../configure/src/core/validators');
const backendValidate = require('../../plugins/core/backend/Config/validate');

const TMS_DIR = path.join(
    __dirname,
    '../../adjacent-servers/resources/tilematrixsets/planetcantile_v4'
);
const loadTms = (id) =>
    JSON.parse(fs.readFileSync(path.join(TMS_DIR, `${id}.json`), 'utf8'));

test.describe('parseTileMatrixSetCRS', () => {
    test('reads projected presets as projected, not longlat', () => {
        for (const id of [
            'MoonSouthPolarSphere',
            'MoonNorthPolarSphere',
            'MarsNorthPolarSphere',
            'MarsSouthPolarSphere',
            'MarsMercatorSphere',
            'MarsWebMercatorSphere',
            'MoonEquidistantCylindricalSphere',
        ]) {
            const result = parseTileMatrixSetCRS(loadTms(id));
            expect(result.proj, id).not.toContain('+proj=longlat');
            expect(result.proj, id).toContain('+units=m');
        }
        expect(
            parseTileMatrixSetCRS(loadTms('MarsMercatorSphere')).proj
        ).toContain('+proj=merc');
        expect(
            parseTileMatrixSetCRS(loadTms('MoonEquidistantCylindricalSphere'))
                .proj
        ).toContain('+proj=eqc');
    });

    test('keeps geographic presets as longlat with degree bounds', () => {
        const result = parseTileMatrixSetCRS(loadTms('MoonGeographicSphere'));
        expect(result.proj).toContain('+proj=longlat');
        expect(result.bounds).toEqual([-180, -90, 180, 90]);
        expect(result.planetRadius).toBe(1737400);
    });

    test('keeps the false easting and northing of polar presets', () => {
        const cases = [
            ['MoonSouthPolarSphere', -90, 200000, 1737400],
            ['MoonNorthPolarSphere', 90, 200000, 1737400],
            ['MarsSouthPolarSphere', -90, 400000, 3396190],
            ['MarsNorthPolarSphere', 90, 400000, 3396190],
        ];
        for (const [id, poleLat, offset, radius] of cases) {
            const result = parseTileMatrixSetCRS(loadTms(id));
            expect(result.proj, id).toContain('+proj=stere');
            expect(result.proj, id).toContain(`+lat_0=${poleLat}`);
            expect(result.planetRadius, id).toBe(radius);

            const geographic = `+proj=longlat +a=${radius} +b=${radius} +no_defs`;
            const [x, y] = proj4(geographic, result.proj, [0, poleLat]);
            expect(x, id).toBeCloseTo(offset, 3);
            expect(y, id).toBeCloseTo(offset, 3);
        }
    });

    test('derives bounds from the origin and the coarsest matrix', () => {
        const tms = loadTms('MoonSouthPolarSphere');
        const matrix = tms.tileMatrices[0];
        const result = parseTileMatrixSetCRS(tms);
        const span = matrix.cellSize * matrix.tileWidth * matrix.matrixWidth;

        expect(result.origin).toEqual(matrix.pointOfOrigin);
        expect(result.bounds[0]).toBeCloseTo(matrix.pointOfOrigin[0], 6);
        expect(result.bounds[3]).toBeCloseTo(matrix.pointOfOrigin[1], 6);
        expect(result.bounds[2]).toBeCloseTo(matrix.pointOfOrigin[0] + span, 6);
        expect(result.bounds[1]).toBeCloseTo(matrix.pointOfOrigin[1] - span, 6);
        // The pole sits inside the tile grid.
        expect(result.bounds[0]).toBeLessThan(200000);
        expect(result.bounds[2]).toBeGreaterThan(200000);
    });

    test('leaves the Earth WebMercatorQuad mapping unchanged', () => {
        const result = parseTileMatrixSetCRS({
            id: 'WebMercatorQuad',
            tileMatrices: [
                {
                    cellSize: 156543.03392804097,
                    pointOfOrigin: [-20037508.342789244, 20037508.342789244],
                    tileWidth: 256,
                    tileHeight: 256,
                    matrixWidth: 1,
                    matrixHeight: 1,
                },
            ],
        });
        expect(result.epsg).toBe('EPSG:3857');
        expect(result.proj).toContain('+proj=merc');
    });
});

const customProjection = (overrides = {}) => ({
    custom: true,
    epsg: 'MOON_SOUTH_POLE',
    proj: '+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=0 +y_0=0 +R=1737400 +units=m +no_defs',
    bounds: ['-900000', '-900000', '900000', '900000'],
    origin: ['-900000', '900000'],
    reszoomlevel: 0,
    resunitsperpixel: '7031.25',
    ...overrides,
});

test.describe('custom projection validation', () => {
    const baseConfig = (projection) => ({
        msv: { view: [0, 0, 0] },
        layers: [],
        tools: [],
        projection,
    });

    test('Configure accepts a complete custom projection', () => {
        expect(validateProjection(customProjection())).toEqual([]);
    });

    test('Configure ignores projection fields when custom is off', () => {
        expect(validateProjection({ custom: false, proj: '' })).toEqual([]);
        expect(validateProjection(undefined)).toEqual([]);
    });

    test('Configure flags an empty or malformed Proj4 String', () => {
        for (const proj of ['', '   ', null, '+lat_0=-90 +units=m']) {
            const fields = validateProjection(customProjection({ proj })).map(
                (e) => e.field
            );
            expect(fields, String(proj)).toEqual(['projection.proj']);
        }
    });

    test('Configure flags non-numeric bounds, origin and resolution', () => {
        const fields = validateProjection(
            customProjection({
                bounds: ['-900000', '', '900000', 'abc'],
                origin: [null, '900000'],
                resunitsperpixel: '',
            })
        ).map((e) => e.field);
        expect(fields).toEqual([
            'projection.bounds.1',
            'projection.bounds.3',
            'projection.origin.0',
            'projection.resunitsperpixel',
        ]);
    });

    test('backend rejects saving a custom projection with no usable Proj4 String', () => {
        for (const proj of ['', '+lat_0=-90 +units=m']) {
            const result = backendValidate(
                baseConfig(customProjection({ proj }))
            );
            expect(result.valid, proj).toBe(false);
            expect(result.errors[0].invalidFields).toEqual(['projection.proj']);
        }
    });

    test('backend accepts valid and disabled custom projections', () => {
        expect(backendValidate(baseConfig(customProjection())).valid).toBe(true);
        expect(
            backendValidate(baseConfig({ custom: false, proj: '' })).valid
        ).toBe(true);
        expect(backendValidate(baseConfig(undefined)).valid).toBe(true);
    });
});
