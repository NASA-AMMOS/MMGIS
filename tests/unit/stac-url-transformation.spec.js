import { test, expect } from '@playwright/test';
import {
    transformStacUrl,
    parseExternalStacUrl,
    formatStacBidx,
    normalizeTitilerExpression,
    buildTiTilerQueryParams,
} from '../../src/essence/Basics/Layers_/LayerUtils.js';
import queryToObject from '@cesium/engine/Source/Core/queryToObject.js';

/**
 * STAC URL Transformation Unit Tests
 * Testing STAC collection URL transformation logic
 *
 * These tests validate the URL transformation logic that converts STAC collection
 * URLs (e.g., stac-collection:name?params) into proper TiTiler PgSTAC HTTP endpoints.
 *
 * The logic being tested is implemented in:
 * - src/essence/Basics/Layers_/LayerUtils.js (transformStacUrl() and parseExternalStacUrl())
 *
 * These functions are imported directly from the source, ensuring tests validate
 * the actual implementation rather than a copy.
 */

test.describe('STAC URL Transformation Logic', () => {
    // Mock location object for tests
    const mockLocation = {
        origin: 'http://localhost:18888',
        pathname: '/MMGIS'
    };

    test('transforms basic STAC collection URL for tiles', () => {
        const url = 'stac-collection:swot_freeboard_monthly_10km';
        const layerData = {
            name: 'SWOT Freeboard',
            cogBands: null,
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain(
            'http://localhost:18888/MMGIS/titilerpgstac/collections/swot_freeboard_monthly_10km'
        );
        expect(result).toContain('/tiles/WebMercatorQuad/{z}/{x}/{y}');
        expect(result).toContain('?assets=asset');
    });

    test('transforms STAC URL with datetime parameter', () => {
        const url =
            'stac-collection:swot_freeboard_monthly_10km?datetime=2024-12-01T00:00:00.000Z/2024-12-31T23:59:59.000Z';
        const layerData = {
            name: 'SWOT Freeboard',
            cogBands: null,
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain(
            'http://localhost:18888/MMGIS/titilerpgstac/collections/swot_freeboard_monthly_10km'
        );
        expect(result).toContain('/tiles/WebMercatorQuad/{z}/{x}/{y}');
        // Note: datetime parameter is typically handled by TimeControl, not in URL transformation
    });

    test('transforms STAC URL with bands for tiles', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Test Layer',
            cogBands: [1, 2, 3],
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain('?assets=asset%7Cbidx%3D1%2C2%2C3');
    });

    test('band selection survives Cesium re-parsing the tile URL', () => {
        // Cesium's UrlTemplateImageryProvider re-parses query strings with
        // queryToObject, which keeps only the text between a param's first and
        // second '='. An unencoded assets=asset|bidx=1 reached TiTiler as
        // assets=asset|bidx and failed with a 422.
        const result = transformStacUrl(
            'stac-collection:test_collection',
            { name: 'Test Layer', cogBands: ['1'], cogExpression: null },
            'tiles',
            mockLocation
        );

        const parsed = queryToObject(result.split('?')[1]);
        expect(parsed.assets).toBe('asset|bidx=1');
    });

    test('transforms STAC URL with resampling for tiles', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Test Layer',
            cogBands: null,
            cogExpression: null,
            cogResampling: 'bilinear',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain('?assets=asset&resampling=bilinear');
    });

    test('transforms STAC URL with custom tile matrix set', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Test Layer',
            cogBands: null,
            cogExpression: null,
            cogResampling: null,
            tileMatrixSet: 'WorldCRS84Quad',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain('/tiles/WorldCRS84Quad/{z}/{x}/{y}');
    });

    test('skips bands when expression exists', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Test Layer',
            cogBands: [1, 2, 3],
            cogExpression: 'asset_b1 + asset_b2',
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should not include bidx parameters when expression is present
        expect(result).not.toContain('bidx');
        expect(result).toContain('?assets=asset');
    });

    test('transforms STAC URL for image type', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Test Image Layer',
            cogBands: null,
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'preview', mockLocation);

        expect(result).toContain(
            'http://localhost:18888/MMGIS/titilerpgstac/collections/test_collection'
        );
        expect(result).toContain('/preview?assets=asset');
    });

    test('transforms STAC URL with multiple parameters', () => {
        const url = 'stac-collection:multi_param_collection';
        const layerData = {
            name: 'Multi Param Layer',
            cogBands: [2, 3, 4],
            cogExpression: null,
            cogResampling: 'nearest',
            tileMatrixSet: 'WorldCRS84Quad',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain('/tiles/WorldCRS84Quad/{z}/{x}/{y}');
        expect(result).toContain('assets=asset%7Cbidx%3D2%2C3%2C4');
        expect(result).toContain('resampling=nearest');
    });

    test('handles STAC URL with null layerData', () => {
        const url = 'stac-collection:test_collection';

        const result = transformStacUrl(url, null, 'tiles', mockLocation);

        expect(result).toContain(
            'http://localhost:18888/MMGIS/titilerpgstac/collections/test_collection'
        );
        expect(result).toContain('/tiles/WebMercatorQuad/{z}/{x}/{y}');
    });

    test('handles malformed STAC URL gracefully', () => {
        const url = 'stac-collection:';
        const layerData = {
            name: 'Malformed Layer',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should still process but with empty collection name
        expect(result).toContain('titilerpgstac/collections/');
    });

    test('handles STAC URL case-insensitively', () => {
        const url = 'STAC-COLLECTION:test_collection';
        const layerData = {
            name: 'Uppercase STAC',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        expect(result).toContain('titilerpgstac/collections/test_collection');
    });

    test('does not transform non-STAC URLs', () => {
        const url = 'http://example.com/tiles/{z}/{x}/{y}.png';
        const layerData = {
            name: 'Regular Tile Layer',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should return the original URL unchanged
        expect(result).toBe(url);
    });

    test('does not transform COG URLs', () => {
        const url = 'COG:http://example.com/image.tif';
        const layerData = {
            name: 'COG Layer',
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should not be transformed since it doesn't start with stac-collection:
        expect(result).toBe(url);
        expect(result).not.toContain('titilerpgstac');
    });

    test('handles empty bands array', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Empty Bands Layer',
            cogBands: [],
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should not add any bidx parameters
        expect(result).not.toContain('bidx');
        expect(result).toContain('?assets=asset');
    });

    test('handles null bands', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Null Bands Layer',
            cogBands: null,
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should not add any bidx parameters
        expect(result).not.toContain('bidx');
        expect(result).toContain('?assets=asset');
    });

    test('handles bands with null values in array', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Partial Bands Layer',
            cogBands: [1, null, 3],
            cogExpression: null,
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should only add bidx for non-null values
        expect(result).toContain('assets=asset%7Cbidx%3D1%2C3');
        expect(result).not.toContain('null');
    });

    test('handles empty expression string', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Empty Expression Layer',
            cogBands: [1, 2],
            cogExpression: '',
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should include bands since expression is empty
        expect(result).toContain('assets=asset%7Cbidx%3D1%2C2');
    });

    test('handles whitespace-only expression', () => {
        const url = 'stac-collection:test_collection';
        const layerData = {
            name: 'Whitespace Expression Layer',
            cogBands: [1, 2],
            cogExpression: '   ',
            cogResampling: null,
        };

        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);

        // Should include bands since expression is only whitespace
        expect(result).toContain('assets=asset%7Cbidx%3D1%2C2');
    });

    test('transforms external STAC URL with full path', () => {
        const url = 'stac-collection:https://mars.nasa.gov/mmgis/titilerpgstac/collections/swot_collection';
        const result = transformStacUrl(url, {}, 'tiles', mockLocation);
        expect(result).toContain('https://mars.nasa.gov/mmgis/titilerpgstac/collections/swot_collection');
        expect(result).toContain('/tiles/WebMercatorQuad/{z}/{x}/{y}');
        expect(result).toContain('?assets=asset');
    });

    test('handles external URL with port number', () => {
        const url = 'stac-collection:https://example.com:8888/titilerpgstac/collections/test_collection';
        const result = transformStacUrl(url, {}, 'tiles', mockLocation);
        expect(result).toContain('https://example.com:8888/titilerpgstac/collections/test_collection');
    });

    test('preserves bands with external URL', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/collections/test_collection';
        const layerData = { cogBands: [1, 2, 3] };
        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);
        expect(result).toContain('assets=asset%7Cbidx%3D1%2C2%2C3');
    });

    test('applies resampling to external URL', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/collections/test_collection';
        const layerData = { cogResampling: 'bilinear' };
        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);
        expect(result).toContain('resampling=bilinear');
    });

    test('transforms external STAC URL for image preview', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/collections/test_collection';
        const result = transformStacUrl(url, {}, 'preview', mockLocation);
        expect(result).toContain('https://example.com/titilerpgstac/collections/test_collection/preview');
        expect(result).toContain('?assets=asset');
    });

    test('applies custom tile matrix set to external URL', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/collections/test_collection';
        const layerData = { tileMatrixSet: 'WorldCRS84Quad' };
        const result = transformStacUrl(url, layerData, 'tiles', mockLocation);
        expect(result).toContain('/tiles/WorldCRS84Quad/{z}/{x}/{y}');
    });

    test('rejects external URL without /collections/ path', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/test_collection';
        const result = transformStacUrl(url, {}, 'tiles', mockLocation);
        expect(result).toBe(url); // Returns original on error
    });

    test('rejects external URL missing collection name', () => {
        const url = 'stac-collection:https://example.com/titilerpgstac/collections/';
        const result = transformStacUrl(url, {}, 'tiles', mockLocation);
        expect(result).toBe(url); // Returns original on error
    });

    test('local STAC URLs continue working unchanged', () => {
        const url = 'stac-collection:local_collection';
        const result = transformStacUrl(url, {}, 'tiles', mockLocation);
        expect(result).toContain('/titilerpgstac/collections/local_collection');
        expect(result).toMatch(/^http/); // Has origin
    });

    test('parseExternalStacUrl validates URLs correctly', () => {
        // Valid external URL
        const valid = parseExternalStacUrl('https://example.com/titilerpgstac/collections/collection');
        expect(valid).toEqual({
            baseUrl: 'https://example.com/titilerpgstac',
            collectionName: 'collection'
        });

        // Missing /collections/ path
        const invalid1 = parseExternalStacUrl('https://example.com/titilerpgstac/collection');
        expect(invalid1).toBeNull();

        // Missing collection name
        const invalid2 = parseExternalStacUrl('https://example.com/titilerpgstac/collections/');
        expect(invalid2).toBeNull();

        // URL with port
        const withPort = parseExternalStacUrl('https://example.com:8888/titilerpgstac/collections/collection');
        expect(withPort).toEqual({
            baseUrl: 'https://example.com:8888/titilerpgstac',
            collectionName: 'collection'
        });

        // URL with subpath
        const withSubpath = parseExternalStacUrl('https://example.com/mmgis/titilerpgstac/collections/my_collection');
        expect(withSubpath).toEqual({
            baseUrl: 'https://example.com/mmgis/titilerpgstac',
            collectionName: 'my_collection'
        });
    });
});

test.describe('formatStacBidx', () => {
    test('joins bands and drops nulls', () => {
        expect(formatStacBidx([1, null, 3])).toBe('1,3');
        expect(formatStacBidx([])).toBe('');
        expect(formatStacBidx(null)).toBe('');
    });
});

test.describe('normalizeTitilerExpression', () => {
    test('maps legacy asset_bX and bare bX/BX to bX', () => {
        expect(normalizeTitilerExpression('asset_b1*2')).toBe('b1*2');
        expect(normalizeTitilerExpression('(B1+asset_B2)/2')).toBe('(b1+b2)/2');
        expect(normalizeTitilerExpression('b1;b2;b3')).toBe('b1;b2;b3');
    });

    test('leaves other identifiers and empty values untouched', () => {
        expect(normalizeTitilerExpression('red_b1 + b10')).toBe('red_b1 + b10');
        expect(normalizeTitilerExpression('')).toBe('');
        expect(normalizeTitilerExpression(null)).toBe(null);
    });
});

test.describe('buildTiTilerQueryParams (globe tiles)', () => {
    const table = [[[0, 0.5], [0, 0, 0, 0]], [[0.5, 1], [253, 231, 37, 255]]];

    test('passes a custom GDAL color table through as colormap', () => {
        const params = buildTiTilerQueryParams({
            splitColonType: 'stac-collection',
            cogColormapJson: JSON.stringify(table),
        });
        expect(params).toContain(`colormap=${encodeURIComponent(JSON.stringify(table))}`);
    });

    test('accepts a color table given as an object', () => {
        const params = buildTiTilerQueryParams({ cogColormapJson: { 1: [10, 40, 85, 255] } });
        expect(params).toBe(`colormap=${encodeURIComponent('{"1":[10,40,85,255]}')}`);
    });

    test('a color table supersedes rescale and the named colormap', () => {
        const params = buildTiTilerQueryParams({
            cogTransform: true,
            cogMin: 0,
            cogMax: 1,
            cogColormap: 'viridis',
            cogColormapJson: JSON.stringify(table),
        });
        expect(params).not.toContain('rescale=');
        expect(params).not.toContain('colormap_name=');
        expect(params).toContain('colormap=');
    });

    test('without a color table, rescale and colormap_name are unchanged', () => {
        const params = buildTiTilerQueryParams({
            cogTransform: true,
            cogMin: 0,
            cogMax: 1,
            cogColormap: 'Viridis',
        });
        expect(params).toBe('rescale=[0,1]&colormap_name=viridis');
    });
});
