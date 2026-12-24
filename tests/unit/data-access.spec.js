const { test, expect } = require('@playwright/test');
const policy = require('../../API/permissions/policy');
const siteAccess = require('../../API/permissions/siteAccess');
const dataAccess = require('../../API/permissions/dataAccess');

const M_ALPHA = '11111111-1111-4111-8111-111111111111';
const M_BRAVO = '22222222-2222-4222-8222-222222222222';
const M_CHARLIE = '33333333-3333-4333-8333-333333333333';

const ALL_MISSIONS = [
  { uuid: M_ALPHA, name: 'Alpha' },
  { uuid: M_BRAVO, name: 'Bravo' },
  { uuid: M_CHARLIE, name: 'Charlie' },
];

const user = (bindings = [], extra = {}) => ({
  kind: 'user',
  id: 1,
  username: 'alice',
  authenticated: true,
  bindings,
  ...extra,
});

const guest = (bindings = [], guestsAllowed = true) => ({
  kind: 'anonymous',
  authenticated: false,
  guestsAllowed,
  bindings,
});

const bind = (role, scope = 'global') => ({ role, scope });
const mScope = (m) => `mission:${m}`;

test.describe('Mission-scoped data_admin policy', () => {
  test('data_admin supports both global and mission scopes', () => {
    expect(policy.ROLES.data_admin.scopes).toEqual(['global', 'mission']);
    expect(policy.MISSION_SCOPED.has('data.datasets.write')).toBe(true);
    expect(policy.MISSION_SCOPED.has('data.geodatasets.write')).toBe(true);
  });

  test('mission-scoped data_admin can write only on bound missions', () => {
    const p = user([bind('data_admin', mScope(M_ALPHA))]);
    expect(policy.can(p, 'data.geodatasets.write', { mission: M_ALPHA })).toBe(true);
    expect(policy.can(p, 'data.geodatasets.write', { mission: M_BRAVO })).toBe(false);
    expect(policy.can(p, 'data.geodatasets.write')).toBe(false);
    expect(policy.missionsWith(p, 'data.geodatasets.write')).toEqual([M_ALPHA]);
    expect(policy.missionsWith(p, 'data.datasets.write')).toEqual([M_ALPHA]);
    expect(policy.capabilitiesOf(p)).toContain('data.geodatasets.write');
    expect(policy.accountRole(p.bindings)).toBe('data_admin');
  });

  test('global data_admin returns null from missionsWith (all missions)', () => {
    const p = user([bind('data_admin', 'global')]);
    expect(policy.can(p, 'data.geodatasets.write')).toBe(true);
    expect(policy.can(p, 'data.geodatasets.write', { mission: M_BRAVO })).toBe(true);
    expect(policy.missionsWith(p, 'data.geodatasets.write')).toBeNull();
  });
});

test.describe('dataAccess.canReadData', () => {
  const WRITE_CAP = 'data.geodatasets.write';

  test('null (all missions) uses canReadSharedFolder semantics', () => {
    const anonNoMissions = guest([], true);
    const anonWithAlpha = guest([bind('viewer', mScope(M_ALPHA))], true);
    const anonLoginRequired = guest([bind('viewer', mScope(M_ALPHA))], false);
    const signedInNoBindings = user([]);

    expect(dataAccess.canReadData(anonNoMissions, null, WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(anonWithAlpha, null, WRITE_CAP)).toBe(true);
    expect(dataAccess.canReadData(anonLoginRequired, null, WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(signedInNoBindings, null, WRITE_CAP)).toBe(true);
  });

  test('empty array ([]) is admin-only (global writer / superadmin)', () => {
    const viewer = user([bind('viewer', mScope(M_ALPHA))]);
    const missionAdmin = user([bind('data_admin', mScope(M_ALPHA))]);
    const globalAdmin = user([bind('data_admin', 'global')]);
    const superAdmin = user([bind('superadmin', 'global')]);

    expect(dataAccess.canReadData(viewer, [], WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(missionAdmin, [], WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(globalAdmin, [], WRITE_CAP)).toBe(true);
    expect(dataAccess.canReadData(superAdmin, [], WRITE_CAP)).toBe(true);
  });

  test('scoped array allows viewers and writers of any listed mission', () => {
    const viewerAlpha = user([bind('viewer', mScope(M_ALPHA))]);
    const viewerBravo = user([bind('viewer', mScope(M_BRAVO))]);
    const dataAdminAlpha = user([bind('data_admin', mScope(M_ALPHA))]);
    const globalDataAdmin = user([bind('data_admin', 'global')]);

    expect(dataAccess.canReadData(viewerAlpha, [M_ALPHA], WRITE_CAP)).toBe(true);
    expect(dataAccess.canReadData(viewerBravo, [M_ALPHA], WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(dataAdminAlpha, [M_ALPHA], WRITE_CAP)).toBe(true);
    expect(dataAccess.canReadData(dataAdminAlpha, [M_BRAVO], WRITE_CAP)).toBe(false);
    expect(dataAccess.canReadData(globalDataAdmin, [M_BRAVO], WRITE_CAP)).toBe(true);
  });
});

test.describe('dataAccess write & mission-editing rules', () => {
  const WRITE_CAP = 'data.geodatasets.write';

  test('canWriteExistingData blocks mission-scoped data_admin on shared or all-missions data', () => {
    const daAlpha = user([bind('data_admin', mScope(M_ALPHA))]);
    const daGlobal = user([bind('data_admin', 'global')]);

    expect(dataAccess.canWriteExistingData(daAlpha, [M_ALPHA], WRITE_CAP)).toBe(true);
    expect(dataAccess.canWriteExistingData(daAlpha, [M_ALPHA, M_BRAVO], WRITE_CAP)).toBe(false);
    expect(dataAccess.canWriteExistingData(daAlpha, null, WRITE_CAP)).toBe(false);
    expect(dataAccess.canWriteExistingData(daAlpha, [], WRITE_CAP)).toBe(false);

    expect(dataAccess.canWriteExistingData(daGlobal, [M_ALPHA, M_BRAVO], WRITE_CAP)).toBe(true);
    expect(dataAccess.canWriteExistingData(daGlobal, null, WRITE_CAP)).toBe(true);
    expect(dataAccess.canWriteExistingData(daGlobal, [], WRITE_CAP)).toBe(true);
  });

  test('resolveCreateMissions defaults global to null and restricts mission-scoped to own missions', () => {
    const daGlobal = user([bind('data_admin', 'global')]);
    const daAlpha = user([bind('data_admin', mScope(M_ALPHA))]);

    expect(dataAccess.resolveCreateMissions(daGlobal, undefined, WRITE_CAP)).toEqual({
      ok: true,
      missions: null,
    });
    expect(dataAccess.resolveCreateMissions(daGlobal, [M_ALPHA], WRITE_CAP)).toEqual({
      ok: true,
      missions: [M_ALPHA],
    });
    expect(dataAccess.resolveCreateMissions(daGlobal, [], WRITE_CAP)).toEqual({
      ok: true,
      missions: [],
    });

    // Mission-scoped data_admin omitting missions gets their own writable missions
    expect(dataAccess.resolveCreateMissions(daAlpha, undefined, WRITE_CAP)).toEqual({
      ok: true,
      missions: [M_ALPHA],
    });
    // Cannot create all-missions (null)
    expect(dataAccess.resolveCreateMissions(daAlpha, null, WRITE_CAP).ok).toBe(false);
    // Cannot attach a mission outside their scope
    expect(dataAccess.resolveCreateMissions(daAlpha, [M_ALPHA, M_BRAVO], WRITE_CAP).ok).toBe(false);
    // Cannot create admin-only ([])
    expect(dataAccess.resolveCreateMissions(daAlpha, [], WRITE_CAP).ok).toBe(false);
  });

  test('resolveUpdateMissions lets mission-scoped data_admin toggle only own missions and preserves others', () => {
    const daAlpha = user([bind('data_admin', mScope(M_ALPHA))]);
    const daAlphaCharlie = user([
      bind('data_admin', mScope(M_ALPHA)),
      bind('data_admin', mScope(M_CHARLIE)),
    ]);

    // Shared with Alpha + Bravo: Alpha admin removes Alpha -> Bravo is preserved
    const removed = dataAccess.resolveUpdateMissions(daAlpha, [M_ALPHA, M_BRAVO], [], WRITE_CAP);
    expect(removed).toEqual({ ok: true, missions: [M_BRAVO] });

    // Shared with Alpha + Bravo: Alpha+Charlie admin adds Charlie -> [Bravo, Alpha, Charlie]
    const added = dataAccess.resolveUpdateMissions(
      daAlphaCharlie,
      [M_ALPHA, M_BRAVO],
      [M_ALPHA, M_CHARLIE],
      WRITE_CAP
    );
    expect(added.ok).toBe(true);
    expect(new Set(added.missions)).toEqual(new Set([M_ALPHA, M_BRAVO, M_CHARLIE]));

    // Bravo-only entry: Alpha admin cannot hijack it by adding Alpha
    expect(dataAccess.resolveUpdateMissions(daAlpha, [M_BRAVO], [M_ALPHA], WRITE_CAP).ok).toBe(false);

    // Cannot edit an all-missions (null) entry
    expect(dataAccess.resolveUpdateMissions(daAlpha, null, [M_ALPHA], WRITE_CAP).ok).toBe(false);

    // Cannot convert to all-missions (null)
    expect(dataAccess.resolveUpdateMissions(daAlpha, [M_ALPHA], null, WRITE_CAP).ok).toBe(false);

    // Cannot leave entry orphaned with []
    expect(dataAccess.resolveUpdateMissions(daAlpha, [M_ALPHA], [], WRITE_CAP).ok).toBe(false);

    // Locked-mission oracle: cannot probe/include hidden mission M_BRAVO in requested list
    expect(
      dataAccess.resolveUpdateMissions(daAlpha, [M_ALPHA, M_BRAVO], [M_ALPHA, M_BRAVO], WRITE_CAP).ok
    ).toBe(false);
  });

  test('empty-mission token cannot read null (all-missions) data', () => {
    const emptyMissionToken = {
      kind: 'token',
      authenticated: true,
      bindings: [bind('viewer', 'global')],
      token: { scopes: ['data.datasets.read'], missions: [] },
    };
    expect(policy.canReadSharedFolder(emptyMissionToken)).toBe(false);
    expect(dataAccess.canReadData(emptyMissionToken, null, 'data.datasets.write')).toBe(false);
  });

  test('normalizeMissionUUIDs fails closed on malformed non-array JSONB values', () => {
    expect(dataAccess.normalizeMissionUUIDs({})).toEqual([]);
    expect(dataAccess.normalizeMissionUUIDs('not-an-array')).toEqual([]);
    expect(dataAccess.normalizeMissionUUIDs(null)).toBeNull();
  });

  test('formatEntryMissions hides private mission names outside caller scope', async () => {
    const daAlpha = user([bind('data_admin', mScope(M_ALPHA))]);
    const formatted = await dataAccess.formatEntryMissions(
      daAlpha,
      [M_ALPHA, M_BRAVO, M_CHARLIE],
      WRITE_CAP,
      ALL_MISSIONS
    );
    expect(formatted).toEqual({
      missions: ['Alpha'],
      other_missions_count: 2,
      can_write: false,
      can_edit_missions: true,
    });
  });
});

test.describe('BYPASS_MISSION_ACCESS_RESTRICTIONS env', () => {
  const prev = process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS;

  test.afterEach(() => {
    if (prev === undefined) delete process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS;
    else process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS = prev;
  });

  test('defaults to false and parses true/false', () => {
    delete process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS;
    expect(siteAccess.bypassMissionAccessRestrictions()).toBe(false);
    process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS = 'true';
    expect(siteAccess.bypassMissionAccessRestrictions()).toBe(true);
    process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS = 'false';
    expect(siteAccess.bypassMissionAccessRestrictions()).toBe(false);
  });

  test('rejects invalid non-boolean values in siteAccess.validate()', () => {
    process.env.SITE_ACCESS = 'optional';
    process.env.BYPASS_MISSION_ACCESS_RESTRICTIONS = 'yes';
    const errors = siteAccess.validate();
    expect(errors.some((e) => e.includes('BYPASS_MISSION_ACCESS_RESTRICTIONS'))).toBe(true);
  });
});
