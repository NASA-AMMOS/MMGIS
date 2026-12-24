/**
 * Unit tests for who may edit a Draw file through POST /api/files/change.
 * Source: plugins/core/backend/Draw/routes/files.js
 */

import { test, expect } from '@playwright/test';
const path = require('path');
const Sequelize = require('sequelize');

let rows = [];
let configs = {};

function matches(row, where) {
  return Reflect.ownKeys(where).every((key) => {
    if (key === Sequelize.Op.or) return where[key].some((w) => matches(row, w));
    return row[key] === where[key];
  });
}

const Userfiles = {
  findOne: async ({ where }) => rows.find((r) => matches(r, where)) || null,
  update: async (values, { where }) => {
    const hit = rows.filter((r) => matches(r, where));
    hit.forEach((r) => Object.assign(r, values));
    return [hit.length];
  },
};

// Stubs only stand in while the route file loads, so other specs get the real modules
const stubbed = new Map();
function stub(rel, exports) {
  const file = require.resolve(path.resolve(__dirname, rel));
  stubbed.set(file, require.cache[file]);
  require.cache[file] = { id: file, filename: file, loaded: true, children: [], exports };
}
const pass = (req, res, next) => next();
stub('../../API/logger.js', () => {});
stub('../../API/database.js', { db: {} });
stub('../../API/connection.js', { sequelize: {} });
stub('../../API/utils.js', {});
stub('../../API/permissions/authorize.js', {
  authorize: Object.assign(() => pass, { public: pass, inHandler: pass }),
  resolvers: {},
  missionNamesWith: async () => [],
});
stub('../../plugins/core/backend/Draw/models/filehistories.js', {});
stub('../../plugins/core/backend/Draw/models/userfiles.js', { Userfiles, UserfilesTEST: Userfiles });
stub('../../plugins/core/backend/Draw/models/userfeatures.js', {});
stub('../../plugins/core/backend/Draw/models/published.js', {});
stub('../../plugins/core/backend/Draw/models/publishedstore.js', {});
stub('../../plugins/core/backend/Draw/routes/draw.js', {});
stub('../../plugins/core/backend/Draw/routes/filesutils.js', { getfile: pass });
stub('../../plugins/core/backend/Webhooks/processes/triggerwebhooks.js', () => {});
stub('../../plugins/core/backend/Config/models/config.js', {
  findOne: async ({ where }) => configs[where.mission] || null,
});

const routeFile = path.resolve(__dirname, '../../plugins/core/backend/Draw/routes/files.js');
const { router } = require(routeFile);
delete require.cache[routeFile];
stubbed.forEach((real, file) => {
  if (real) require.cache[file] = real;
  else delete require.cache[file];
});

const change = router.stack.find((l) => l.route && l.route.path === '/change').route.stack.pop().handle;

async function post(user, isLead, body) {
  let sent;
  await change({ user, groups: { 'mmgis-group': isLead }, body, originalUrl: '/api/files/change' }, { send: (d) => (sent = d) });
  // The route answers from the update's promise chain
  for (let i = 0; i < 5 && sent === undefined; i++) await new Promise((r) => setImmediate(r));
  return sent;
}

const drawConfig = (leadsCanEditFileInfo) => ({
  config: { tools: [{ name: 'Draw', variables: { leadsCanEditFileInfo } }] },
});
const file = (id) => rows.find((r) => r.id === id);

test.describe('POST /api/files/change', () => {
  test.beforeEach(() => {
    configs = { On: drawConfig(true), Off: drawConfig(false), B: drawConfig(false) };
    rows = [
      { id: 1, file_owner: 'owner', file_name: 'on-public', public: '1', is_master: false, mission: 'On' },
      { id: 2, file_owner: 'owner', file_name: 'on-private', public: '0', is_master: false, mission: 'On' },
      { id: 3, file_owner: 'owner', file_name: 'off-public', public: '1', is_master: false, mission: 'Off' },
      { id: 4, file_owner: 'owner', file_name: 'off-private', public: '0', is_master: false, mission: 'Off' },
      { id: 5, file_owner: 'owner', file_name: 'none-public', public: '1', is_master: false, mission: null },
      { id: 6, file_owner: 'lead', file_name: 'leads-own', public: '0', is_master: false, mission: 'Off' },
      { id: 7, file_owner: 'group', file_name: 'master', public: '1', is_master: true, mission: 'On' },
    ];
  });

  test('owners edit their own files', async () => {
    await post('owner', false, { id: 4, file_name: 'renamed', public: 1 });
    expect(file(4)).toMatchObject({ file_name: 'renamed', public: 1 });
  });

  test('other users cannot edit a file', async () => {
    await post('other', false, { id: 1, file_name: 'renamed', public: 0 });
    expect(file(1)).toMatchObject({ file_name: 'on-public', public: '1' });
  });

  test('leads edit their own files whatever the setting', async () => {
    await post('lead', true, { id: 6, file_name: 'renamed' });
    expect(file(6).file_name).toBe('renamed');
  });

  test('leads cannot edit file info when leadsCanEditFileInfo is false', async () => {
    await post('lead', true, { id: 3, file_name: 'renamed', public: 0 });
    await post('lead', true, { id: 4, file_name: 'renamed', public: 1, publicity_type: 'all_edit', public_editors: 'lead' });
    expect(file(3)).toMatchObject({ file_name: 'off-public', public: '1' });
    expect(file(4)).toEqual({ id: 4, file_owner: 'owner', file_name: 'off-private', public: '0', is_master: false, mission: 'Off' });
  });

  test('leads cannot edit file info when the setting is missing or the file has no mission', async () => {
    configs.Off = { config: { tools: [{ name: 'Draw' }] } };
    await post('lead', true, { id: 3, file_name: 'renamed' });
    await post('lead', true, { id: 5, file_name: 'renamed' });
    expect(file(3).file_name).toBe('off-public');
    expect(file(5).file_name).toBe('none-public');
  });

  test('leads edit the info of public files when leadsCanEditFileInfo is true', async () => {
    await post('lead', true, { id: 1, file_name: 'renamed', public: 0 });
    expect(file(1)).toMatchObject({ file_name: 'renamed', public: 0 });
  });

  test('leads cannot edit private files even when leadsCanEditFileInfo is true', async () => {
    await post('lead', true, { id: 2, file_name: 'renamed', public: 1 });
    expect(file(2)).toMatchObject({ file_name: 'on-private', public: '0' });
  });

  test('leads can still reassign the mission of files they cannot edit', async () => {
    const r = await post('lead', true, { id: 4, mission: 'B' });
    expect(r.status).toBe('success');
    expect(file(4)).toEqual({ id: 4, file_owner: 'owner', file_name: 'off-private', public: '0', is_master: false, mission: 'B' });
  });

  test('a denied edit is reported as a failure and changes nothing, with or without a mission', async () => {
    const before = JSON.parse(JSON.stringify(rows));
    for (const id of [2, 4, 5, 7, 99]) {
      expect((await post('lead', true, { id, file_name: 'renamed' })).status).toBe('failure');
      expect((await post('lead', true, { id, file_name: 'renamed', mission: 'B' })).status).toBe('failure');
    }
    expect((await post('other', false, { id: 1, file_name: 'renamed' })).status).toBe('failure');
    expect(rows).toEqual(before);
  });

  test('an allowed edit is reported as a success', async () => {
    expect((await post('owner', false, { id: 4, file_name: 'renamed' })).status).toBe('success');
    expect((await post('lead', true, { id: 1, file_name: 'renamed', mission: 'B' })).status).toBe('success');
    expect(file(1)).toMatchObject({ file_name: 'renamed', mission: 'B' });
  });

  test('master files stay read-only', async () => {
    await post('lead', true, { id: 7, file_name: 'renamed', mission: 'B' });
    expect(file(7)).toMatchObject({ file_name: 'master', mission: 'On' });
  });
});
