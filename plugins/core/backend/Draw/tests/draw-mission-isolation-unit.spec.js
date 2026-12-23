/**
 * Unit tests for the per-mission isolation of Draw files (#1094, #1125).
 * Source: plugins/core/backend/Draw/routes/files.js (/getfiles, /make, /change)
 * The tables are in-memory fakes, so no server or database is needed.
 */

import { test, expect } from '@playwright/test';
const path = require('path');
const { Op } = require('sequelize');

const root = path.resolve(__dirname, '../../../../..');
const ROUTES = path.join(root, 'plugins/core/backend/Draw/routes/files.js');

// Does a row match a Sequelize `where`? Covers only what the three routes use.
function matches(row, where) {
  return Reflect.ownKeys(where).every((key) => {
    const cond = where[key];
    if (key === Op.and) return cond.every((w) => matches(row, w));
    if (key === Op.or) return cond.some((w) => matches(row, w));
    if (typeof key === 'symbol') throw new Error(`Unsupported operator ${String(key)}`);
    const value = row[key] === undefined ? null : row[key];
    if (cond !== null && typeof cond === 'object') {
      const ops = Reflect.ownKeys(cond);
      if (ops.length !== 1 || ops[0] !== Op.ne) throw new Error(`Unsupported condition on ${key}`);
      return value !== cond[Op.ne];
    }
    return value === cond;
  });
}

// A fake user_files table
function fakeTable() {
  const rows = [];
  return {
    rows,
    findAll: async ({ where }) => rows.filter((r) => matches(r, where)).map((r) => ({ ...r })),
    findOne: async ({ where }) => {
      const row = rows.find((r) => matches(r, where));
      return row ? { ...row } : null;
    },
    create: async (values) => {
      const row = { id: rows.length + 1, is_master: false, ...values };
      rows.push(row);
      return { ...row };
    },
    update: async (values, { where }) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => Object.assign(r, values));
      return [hit.length];
    },
  };
}

const Userfiles = fakeTable();
const UserfilesTEST = fakeTable();
// Rows of the configs table: { mission, version, config }
const configs = [];
// What missionNamesWith(req, 'mission.view') answers; null means every mission
let viewable = null;

const allow = () => (req, res, next) => next();

const STUBS = {
  'API/logger.js': () => {},
  'API/database.js': { db: {} },
  'API/connection.js': { sequelize: {} },
  'API/permissions/authorize.js': {
    authorize: allow,
    resolvers: {},
    missionNamesWith: async () => viewable,
  },
  'plugins/core/backend/Draw/models/filehistories.js': {},
  'plugins/core/backend/Draw/models/userfiles.js': { Userfiles, UserfilesTEST, makeMasterFiles: () => {} },
  'plugins/core/backend/Draw/models/userfeatures.js': {},
  'plugins/core/backend/Draw/models/published.js': {},
  'plugins/core/backend/Draw/models/publishedstore.js': {},
  'plugins/core/backend/Draw/routes/draw.js': {},
  'plugins/core/backend/Draw/routes/filesutils.js': { getfile: (req, res) => res.send({}) },
  'plugins/core/backend/Config/models/config.js': {
    findOne: async ({ where }) =>
      configs.filter((c) => c.mission === where.mission).sort((a, b) => b.version - a.version)[0] || null,
  },
  'plugins/core/backend/Webhooks/processes/triggerwebhooks.js': () => {},
};

const replaced = [];
let files;
test.beforeAll(() => {
  for (const [rel, exports] of Object.entries(STUBS)) {
    const file = require.resolve(path.join(root, rel));
    replaced.push([file, require.cache[file]]);
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
  }
  delete require.cache[require.resolve(ROUTES)];
  files = require(ROUTES);
});
test.afterAll(() => {
  for (const [file, entry] of replaced) {
    if (entry) require.cache[file] = entry;
    else delete require.cache[file];
  }
  delete require.cache[require.resolve(ROUTES)];
});

test.beforeEach(() => {
  Userfiles.rows.length = 0;
  UserfilesTEST.rows.length = 0;
  configs.length = 0;
  viewable = null;
});

// Runs a route's middleware and handler; resolves with what it sends
function call(routePath, { user = 'alice', lead = false, body = {} } = {}) {
  const layer = files.router.stack.find((l) => l.route && l.route.path === routePath);
  const handlers = layer.route.stack.map((s) => s.handle);
  const req = {
    user,
    leadGroupName: 'mmgis-group',
    groups: lead ? { 'mmgis-group': true } : {},
    body,
    originalUrl: `/api/files${routePath}`,
  };
  return new Promise((resolve, reject) => {
    const res = { send: resolve };
    let i = 0;
    const next = (err) => {
      if (err) return reject(err);
      Promise.resolve(handlers[i++](req, res, next)).catch(reject);
    };
    next();
  });
}

// A mission whose latest configuration has a Draw tool with these variables
function addMission(mission, variables, version = 0) {
  const tool = { name: 'Draw' };
  if (variables) tool.variables = variables;
  configs.push({ mission, version, config: { tools: [{ name: 'Layers' }, tool] } });
}

function addFile(file_name, values = {}) {
  const row = {
    id: Userfiles.rows.length + 1,
    file_owner: 'alice',
    file_name,
    is_master: false,
    public: '1',
    hidden: '0',
    mission: null,
    ...values,
  };
  Userfiles.rows.push(row);
  return row;
}

async function listed(options) {
  const out = await call('/getfiles', options);
  expect(out.status).toBe('success');
  return out.body.map((f) => f.file_name);
}

test.describe('Draw files per-mission isolation', { tag: '@unit' }, () => {
  test.describe('/getfiles', () => {
    test('returns the files of the queried mission and not those of another mission', async () => {
      addMission('A');
      addMission('B');
      addFile('in-a', { mission: 'A' });
      addFile('in-b', { mission: 'B' });
      expect(await listed({ body: { mission: 'A' } })).toEqual(['in-a']);
      expect(await listed({ body: { mission: 'B' } })).toEqual(['in-b']);
    });

    test('legacy files without a mission are listed unless showNullMissionFiles is false', async () => {
      addMission('Unset');
      addMission('On', { showNullMissionFiles: true });
      addMission('Off', { showNullMissionFiles: false });
      addFile('legacy', { mission: null });
      addFile('in-off', { mission: 'Off' });
      expect(await listed({ body: { mission: 'Unset' } })).toEqual(['legacy']);
      expect(await listed({ body: { mission: 'On' } })).toEqual(['legacy']);
      expect(await listed({ body: { mission: 'Off' } })).toEqual(['in-off']);
    });

    test('master files are listed unless showMasterFiles is false, even those of the same mission', async () => {
      addMission('Unset');
      addMission('On', { showMasterFiles: true });
      addMission('Off', { showMasterFiles: false, showNullMissionFiles: true });
      addFile('ROI', { file_owner: 'group', is_master: true, mission: null });
      addFile('OFF-MASTER', { file_owner: 'group', is_master: true, mission: 'Off' });
      addFile('in-off', { mission: 'Off' });
      expect(await listed({ body: { mission: 'Unset' } })).toEqual(['ROI', 'OFF-MASTER']);
      expect(await listed({ body: { mission: 'On' } })).toEqual(['ROI', 'OFF-MASTER']);
      expect(await listed({ body: { mission: 'Off' } })).toEqual(['in-off']);
    });

    test('the flags come from the latest configuration version of the mission', async () => {
      addMission('A', { showNullMissionFiles: true }, 0);
      addMission('A', { showNullMissionFiles: false }, 2);
      addMission('A', { showNullMissionFiles: true }, 1);
      addFile('legacy');
      addFile('in-a', { mission: 'A' });
      expect(await listed({ body: { mission: 'A' } })).toEqual(['in-a']);
    });

    test('an unknown mission fails', async () => {
      addMission('A');
      addFile('in-a', { mission: 'A' });
      addFile('legacy');
      expect(await call('/getfiles', { body: { mission: 'Nope' } })).toEqual({
        status: 'failure',
        message: 'Failed to get files. Unknown mission.',
        body: {},
      });
    });

    test("another user's private files stay hidden whatever the mission", async () => {
      addMission('A');
      addMission('B');
      addFile('bob-private-a', { file_owner: 'bob', public: '0', mission: 'A' });
      addFile('bob-private-legacy', { file_owner: 'bob', public: '0' });
      addFile('bob-public-a', { file_owner: 'bob', mission: 'A' });
      addFile('alice-private-a', { public: '0', mission: 'A' });
      expect(await listed({ body: { mission: 'A' } })).toEqual(['bob-public-a', 'alice-private-a']);
      expect(await listed({ body: { mission: 'B' } })).toEqual([]);
      expect(await listed({ body: {} })).toEqual(['bob-public-a', 'alice-private-a']);
      expect(await listed({ user: 'bob', body: { mission: 'A' } })).toEqual([
        'bob-private-a',
        'bob-private-legacy',
        'bob-public-a',
      ]);
    });

    test('hidden files are not listed', async () => {
      addMission('A');
      addFile('removed', { mission: 'A', hidden: '1' });
      addFile('in-a', { mission: 'A' });
      expect(await listed({ body: { mission: 'A' } })).toEqual(['in-a']);
    });

    // Current behavior: the isolation depends on the client sending `mission`
    test('without a mission, files of every mission are listed', async () => {
      addMission('A', { showNullMissionFiles: false, showMasterFiles: false });
      addMission('B');
      addFile('in-a', { mission: 'A' });
      addFile('in-b', { mission: 'B' });
      addFile('legacy');
      addFile('ROI', { file_owner: 'group', is_master: true });
      expect(await listed({ body: {} })).toEqual(['in-a', 'in-b', 'legacy', 'ROI']);
    });
  });

  test.describe('/make', () => {
    test('saves the mission on the new file', async () => {
      addMission('A');
      const out = await call('/make', { body: { file_name: 'new', intent: 'all', mission: 'A' } });
      expect(out).toEqual({ status: 'success', message: 'Successfully made a new file.', body: { file_id: 1 } });
      expect(Userfiles.rows).toHaveLength(1);
      expect(Userfiles.rows[0]).toMatchObject({ file_owner: 'alice', file_name: 'new', mission: 'A' });
      expect(await listed({ body: { mission: 'A' } })).toEqual(['new']);
    });

    test('rejects an unknown mission', async () => {
      addMission('A');
      const out = await call('/make', { body: { file_name: 'new', mission: 'Nope' } });
      expect(out).toEqual({
        status: 'failure',
        message: 'Failed to make a new file. Unknown mission.',
        body: {},
      });
      expect(Userfiles.rows).toHaveLength(0);
    });

    test('rejects a mission the caller cannot view', async () => {
      addMission('A');
      addMission('B');
      viewable = ['A'];
      const out = await call('/make', { body: { file_name: 'new', mission: 'B' } });
      expect(out.status).toBe('failure');
      expect(out.message).toBe('Failed to make a new file. Unknown mission.');
      expect(Userfiles.rows).toHaveLength(0);
    });

    test('without a mission, makes a legacy file with a NULL mission', async () => {
      addMission('A');
      const out = await call('/make', { body: { file_name: 'new' } });
      expect(out.status).toBe('success');
      expect(Userfiles.rows).toHaveLength(1);
      expect(Userfiles.rows[0].mission).toBeNull();
    });
  });

  test.describe('/change', () => {
    test('a lead can move a file to another existing mission', async () => {
      addMission('A', { leadsCanEditFileInfo: true });
      addMission('B', { leadsCanEditFileInfo: true });
      const file = addFile('bob-file', { file_owner: 'bob', mission: 'A' });
      const out = await call('/change', { user: 'lead', lead: true, body: { id: file.id, mission: 'B' } });
      expect(out).toEqual({ status: 'success', message: 'File edited.', body: {} });
      expect(file.mission).toBe('B');
      expect(await listed({ body: { mission: 'A' } })).toEqual([]);
      expect(await listed({ body: { mission: 'B' } })).toEqual(['bob-file']);
    });

    test("a non-lead cannot change a file's mission, not even on their own file", async () => {
      addMission('A');
      addMission('B');
      const own = addFile('own', { mission: 'A' });
      const other = addFile('bob-file', { file_owner: 'bob', mission: 'A' });
      await call('/change', { body: { id: own.id, file_name: 'renamed', mission: 'B' } });
      await call('/change', { body: { id: other.id, file_name: 'renamed', mission: 'B' } });
      // The owner's other edits still apply
      expect(own).toMatchObject({ file_name: 'renamed', mission: 'A' });
      expect(other).toMatchObject({ file_name: 'bob-file', mission: 'A' });
    });

    test('a lead cannot move a file to an unknown mission', async () => {
      addMission('A', { leadsCanEditFileInfo: true });
      const file = addFile('bob-file', { file_owner: 'bob', mission: 'A' });
      const out = await call('/change', {
        user: 'lead',
        lead: true,
        body: { id: file.id, file_name: 'renamed', mission: 'Nope' },
      });
      expect(out).toEqual({
        status: 'failure',
        message: 'Failed to edit file. Unknown mission.',
        body: {},
      });
      expect(file).toMatchObject({ file_name: 'bob-file', mission: 'A' });
    });
  });
});
