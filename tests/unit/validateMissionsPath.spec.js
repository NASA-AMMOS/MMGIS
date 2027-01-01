/**
 * Unit tests for API/validateMissionsPath.js — the shared guard that keeps
 * client-supplied dataset paths inside the Missions directory before they
 * reach GDAL or the filesystem.
 */

import { test, expect } from '@playwright/test';
const fs = require('fs');
const os = require('os');
const path = require('path');
const validateMissionsPath = require('../../API/validateMissionsPath');
const validateConfig = require('../../plugins/core/backend/Config/validate');

const missionsDir = path.resolve(__dirname, '../..', 'Missions');

test.describe('validateMissionsPath', () => {
  test('accepts leading-slash and relative Missions paths alike', () => {
    for (const p of [
      '/Missions/MSL/Layers/DEM.tif',
      'Missions/MSL/Layers/DEM.tif',
    ]) {
      const result = validateMissionsPath(p);
      expect(result.error).toBeUndefined();
      expect(result.resolved).toBe(path.join(missionsDir, 'MSL/Layers/DEM.tif'));
    }
  });

  test('allows cross-mission ../ that stays under Missions', () => {
    const result = validateMissionsPath(
      '/Missions/MSL/Layers/../../M20/Layers/DEM.tif'
    );
    expect(result.error).toBeUndefined();
    expect(result.resolved).toBe(path.join(missionsDir, 'M20/Layers/DEM.tif'));
  });

  test('rejects traversal out of Missions', () => {
    for (const p of [
      '/Missions/../../etc/passwd',
      '/Missions/MSL/../../../etc/passwd',
      '/Missions/%2e%2e/%2e%2e/etc/passwd',
    ]) {
      expect(validateMissionsPath(p).error).toBeTruthy();
    }
  });

  test('keeps file names containing a percent sign intact', () => {
    // Consumers decode once, so only one layer may be peeled off here.
    expect(validateMissionsPath('/Missions/M20/Data/50%25_dem.tif').resolved).toBe(
      path.join(missionsDir, 'M20/Data/50%_dem.tif')
    );
    expect(validateMissionsPath('/Missions/M20/Data/a%2520b.tif').resolved).toBe(
      path.join(missionsDir, 'M20/Data/a%20b.tif')
    );
  });

  test('rejects double-encoded traversal out of Missions', () => {
    expect(
      validateMissionsPath('/Missions/%252e%252e/%252e%252e/etc/passwd').error
    ).toBeTruthy();
  });

  test('rejects absolute paths outside Missions', () => {
    expect(validateMissionsPath('/etc/passwd').error).toBeTruthy();
    expect(validateMissionsPath('/../package.json').error).toBeTruthy();
  });

  test('rejects GDAL dataset strings that are not filesystem paths', () => {
    // Inline VRT XML: VRTRawRasterBand maps raw bytes of an arbitrary file
    // onto pixel values, so GDAL must never see one of these.
    const vrt =
      '<VRTDataset rasterXSize="64" rasterYSize="1">' +
      '<VRTRasterBand dataType="Byte" band="1" subClass="VRTRawRasterBand">' +
      '<SourceFilename relativeToVRT="0">/etc/passwd</SourceFilename>' +
      '</VRTRasterBand></VRTDataset>';
    expect(validateMissionsPath(vrt).error).toBeTruthy();
    expect(validateMissionsPath('/vsicurl/http://169.254.169.254/').error).toBeTruthy();
    expect(validateMissionsPath('GTIFF_DIR:1:/etc/passwd').error).toBeTruthy();
  });

  test('rejects missing paths and invalid encodings', () => {
    expect(validateMissionsPath(undefined).error).toBeTruthy();
    expect(validateMissionsPath(null).error).toBeTruthy();
    expect(validateMissionsPath('/Missions/%E0%A4%A').error).toBeTruthy();
  });

  test('rejects raw, encoded, and double-encoded null bytes', () => {
    expect(validateMissionsPath('/Missions/MSL/a\0b.tif').error).toMatch(/null byte/i);
    expect(validateMissionsPath('/Missions/MSL/a%00b.tif').error).toMatch(/null byte/i);
    expect(validateMissionsPath('/Missions/MSL/a%2500b.tif').error).toMatch(/null byte/i);
  });

  test('rejects symlinks inside Missions pointing outside Missions', () => {
    const tmpLink = path.join(missionsDir, `_test_symlink_escape_${process.pid}_${Date.now()}`);
    const createdMissions = !fs.existsSync(missionsDir);
    if (createdMissions) fs.mkdirSync(missionsDir, { recursive: true });
    fs.symlinkSync(os.tmpdir(), tmpLink);
    try {
      const linkName = path.basename(tmpLink);
      expect(validateMissionsPath(`/Missions/${linkName}/secret.tif`).error).toMatch(/access denied/i);
    } finally {
      try {
        fs.unlinkSync(tmpLink);
      } catch (_) {}
      if (createdMissions) {
        try {
          fs.rmdirSync(missionsDir);
        } catch (_) {}
      }
    }
  });

  test('Config validate reports layer errors even when top-level structure has errors', () => {
    const res = validateConfig({
      layers: [{ name: 'BadTile', type: 'tile' }],
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
    expect(res.errors.some((e) => /msv|mission/i.test(e.reason))).toBe(true);
    expect(res.errors.some((e) => /BadTile|url/i.test(e.reason))).toBe(true);
  });

  test('Config validate rejects non-array layers and null layer entries without throwing', () => {
    const nonArray = validateConfig({ msv: {}, layers: 'not-an-array', tools: [] });
    expect(nonArray.valid).toBe(false);
    expect(nonArray.errors.some((e) => /must be an array/i.test(e.reason))).toBe(true);

    const nullEntry = validateConfig({ layers: [null] });
    expect(nullEntry.valid).toBe(false);
    expect(nullEntry.errors.some((e) => /msv|mission/i.test(e.reason))).toBe(true);
    expect(nullEntry.errors.some((e) => /must be an object/i.test(e.reason))).toBe(true);
  });

  test('canViewMissionsPath fails closed on cross-mission .. traversal and Missions root', async () => {
    const trav = validateMissionsPath('/Missions/Public/../Secret/dem.tif');
    expect(trav.error).toBeUndefined();
    expect(await validateMissionsPath.canViewMissionsPath({}, trav)).toBe(false);

    const rootOnly = validateMissionsPath('/Missions/');
    expect(rootOnly.error).toBeUndefined();
    expect(await validateMissionsPath.canViewMissionsPath({}, rootOnly)).toBe(false);

    expect(await validateMissionsPath.canViewMissionsPath({}, { error: 'bad' })).toBe(false);
  });

  test('canViewMissionsPath enforces checkMissionFileViewingPermission including custom missionFolderName', async () => {
    const configsPath = require.resolve('../../plugins/core/backend/Config/routes/configs');
    const origExport = require.cache[configsPath];
    const allowedFolders = new Set(['PublicMission', 'CustomAllowedFolder']);
    require.cache[configsPath] = {
      id: configsPath,
      filename: configsPath,
      loaded: true,
      exports: {
        checkMissionFileViewingPermission: (forbid) => (req, res, next) => {
          const folder = String(req.path || '').split('/').filter(Boolean)[0];
          if (allowedFolders.has(folder)) next();
          else forbid(req, res);
        },
      },
    };
    try {
      const okPublic = validateMissionsPath('/Missions/PublicMission/dem.tif');
      const okCustom = validateMissionsPath('/Missions/CustomAllowedFolder/dem.tif');
      const deniedSecret = validateMissionsPath('/Missions/SecretMission/dem.tif');
      const deniedCustom = validateMissionsPath('/Missions/CustomSecretFolder/dem.tif');

      expect(await validateMissionsPath.canViewMissionsPath({}, okPublic)).toBe(true);
      expect(await validateMissionsPath.canViewMissionsPath({}, okCustom)).toBe(true);
      expect(await validateMissionsPath.canViewMissionsPath({}, deniedSecret)).toBe(false);
      expect(await validateMissionsPath.canViewMissionsPath({}, deniedCustom)).toBe(false);
    } finally {
      if (origExport) require.cache[configsPath] = origExport;
      else delete require.cache[configsPath];
    }
  });

  test('rejects double- and triple-encoded cross-mission traversal', () => {
    for (const p of [
      '/Missions/Allowed/%252e%252e/Restricted/dem.tif',
      '/Missions/Allowed/%25252e%25252e/Restricted/dem.tif',
      '/Missions/Allowed/sub/%252e%252e/%252e%252e/Restricted/dem.tif',
    ]) {
      const result = validateMissionsPath(p);
      expect(result.error).toBeTruthy();
      expect(result.resolved).toBeUndefined();
    }
  });

  test('HorizonProfile.py uses raw sys.argv[1] without unquote', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../../plugins/core/backend/Sightline/scripts/HorizonProfile.py'),
      'utf8'
    );
    expect(src).not.toMatch(/\bunquote\s*\(/);
    expect(src).toContain('raster_path = sys.argv[1]');
  });
});
