/**
 * Unit tests for request principals behind a proxy login provider:
 * a local account signed in behind the proxy, proxy-only users, bearer tokens,
 * connection storage for those principals, and the websocket's saved proxy identity.
 * Database models are replaced with in-memory fakes.
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const { Op } = require('sequelize');

const root = path.resolve(__dirname, '../..');
const users = { 1: { id: 1, username: 'admin' }, 2: { id: 2, username: 'other' } };
const bindingRows = [
  { id: 1, role: 'superadmin', scope_type: 'global', subject_type: 'user', subject_id: '1' },
  { id: 2, role: 'viewer', scope_type: 'global', subject_type: 'audience', subject_id: 'authenticated' },
];
const tokens = {};

const fakeModels = {
  User: { findOne: async ({ where }) => users[where.id] || null },
  AuthGroupMember: { findAll: async () => [] },
  AuthGroup: { findAll: async () => [] },
  AuthIdentity: { findAll: async () => [] },
  RoleBinding: {
    findAll: async ({ where }) =>
      bindingRows.filter((r) =>
        where[Op.or].some((s) => s.subject_type === r.subject_type && s.subject_id === r.subject_id)
      ),
  },
};
const fakeTokens = {
  findOne: async ({ where }) => (where.token_hash ? tokens[where.token_hash] || null : null),
  update: async () => [1],
};

function stub(rel, exports) {
  const file = require.resolve(path.join(root, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

let principal, policy, connections, savedProxyIdentity;
const saved = {};

test.beforeAll(() => {
  for (const k of ['AUTH_PROVIDERS', 'SITE_ACCESS', 'AUTH_LOCAL_LOGIN', 'AUTH_TOKENS']) saved[k] = process.env[k];
  delete process.env.AUTH_TOKENS;
  process.env.AUTH_PROVIDERS = '["proxy","local"]';
  process.env.SITE_ACCESS = 'required';
  delete process.env.AUTH_LOCAL_LOGIN;
  stub('API/permissions/models.js', fakeModels);
  stub('plugins/core/backend/Users/models/user.js', { User: fakeModels.User });
  stub('plugins/core/backend/LongTermToken/models/longtermtokens.js', { LongTermTokens: fakeTokens });
  principal = require(path.join(root, 'API/permissions/principal.js'));
  policy = require(path.join(root, 'API/permissions/policy.js'));
  connections = require(path.join(root, 'API/connections'));
  ({ savedProxyIdentity } = require(path.join(root, 'API/websocket.js')));
  const raw = 'mmgis-unit-test-token-value';
  tokens[principal.hashToken(raw)] = {
    id: 5, name: 't', created_by_user_id: 1, scopes: null, missions: null,
    last_used_at: new Date(), expires_at: null,
  };
  tokens[principal.hashToken('mmgis-unit-test-viewer-token')] = {
    id: 6, name: 'v', created_by_user_id: 2, scopes: null, missions: null,
    last_used_at: new Date(), expires_at: null,
  };
});

test.afterAll(() => {
  for (const k of Object.keys(saved))
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
});

test.beforeEach(() => principal.invalidate());

const proxyIdentity = { provider: 'proxy', subject: 'jdoe', username: 'jdoe', groups: [], session: 's1' };

test.describe('accounts linked only to a provider that is not enabled', () => {
  test('keep a local session (from a reset link) but not their API tokens', async () => {
    const orig = fakeModels.AuthIdentity.findAll;
    fakeModels.AuthIdentity.findAll = async ({ where }) => (where.user_id === 1 ? [{ provider: 'ldap' }] : []);
    try {
      const viaToken = await principal.resolvePrincipal({ headers: { authorization: 'Bearer mmgis-unit-test-token-value' }, session: {} });
      expect(viaToken.kind).toBe('invalid_token');
      const viaSession = await principal.resolvePrincipal({ headers: {}, session: { uid: 1 } });
      expect(viaSession.authenticated).toBe(true);
      expect(viaSession.username).toBe('admin');
      expect(await principal.tokensOffFor(1)).toEqual(['ldap']);
      expect(await principal.tokensOffFor(2)).toEqual([]);
    } finally {
      fakeModels.AuthIdentity.findAll = orig;
    }
  });
});

test('an account with an enabled provider link besides a disabled one follows the enabled one', async () => {
  const orig = fakeModels.AuthIdentity.findAll;
  fakeModels.AuthIdentity.findAll = async ({ where }) => (where.user_id === 1 ? [{ provider: 'ldap' }, { provider: 'proxy' }] : []);
  try {
    expect(await principal.tokensOffFor(1)).toEqual([]);
  } finally {
    fakeModels.AuthIdentity.findAll = orig;
  }
});

test.describe('groups of a provider that is not enabled', () => {
  test('grant nothing, while local groups still do', async () => {
    const orig = { members: fakeModels.AuthGroupMember.findAll, groups: fakeModels.AuthGroup.findAll };
    bindingRows.push(
      { id: 90, role: 'data_admin', scope_type: 'global', subject_type: 'group', subject_id: '10' },
      { id: 91, role: 'editor', scope_type: 'global', subject_type: 'group', subject_id: '11' }
    );
    fakeModels.AuthGroupMember.findAll = async ({ where }) =>
      where.user_id === 2 ? [{ group_id: 10 }, { group_id: 11 }] : [];
    // ldap isn't in AUTH_PROVIDERS here
    fakeModels.AuthGroup.findAll = async ({ where }) =>
      [{ id: 10, source: 'ldap' }, { id: 11, source: 'local' }].filter((g) => where.id.includes(g.id));
    try {
      const p = await principal.resolvePrincipal({ headers: {}, session: { uid: 2 } });
      expect(p.groupIds).toEqual([11]);
      expect(p.bindings.map((b) => b.role)).toContain('editor');
      expect(p.bindings.map((b) => b.role)).not.toContain('data_admin');
    } finally {
      bindingRows.splice(bindingRows.findIndex((r) => r.id === 90), 2);
      fakeModels.AuthGroupMember.findAll = orig.members;
      fakeModels.AuthGroup.findAll = orig.groups;
    }
  });
});

test.describe('local account signed in behind the proxy', () => {
  test('the proxy user is the identity and the local account adds its access', async () => {
    const p = await principal.resolvePrincipal({ headers: {}, session: { uid: 1 }, identity: proxyIdentity });
    expect(p.kind).toBe('external');
    expect(p.username).toBe('jdoe');
    expect(p.provider).toBe('proxy');
    expect(p.userId).toBe(1);
    expect(p.localUserId).toBe(1);
    expect(p.localUsername).toBe('admin');
    expect(policy.isSuperAdmin(p)).toBe(true);
  });

  test('can create tokens, and the capability list says so', async () => {
    const p = await principal.resolvePrincipal({ headers: {}, session: { uid: 1 }, identity: proxyIdentity });
    expect(policy.can(p, 'tokens.create')).toBe(true);
    expect(policy.capabilitiesOf(p)).toContain('tokens.create');
  });

  test('keeps its connections on the local account', async () => {
    const p = await principal.resolvePrincipal({ headers: {}, session: { uid: 1 }, identity: proxyIdentity });
    expect(connections.storageFor(p, { guests: false })).toBe('account');
    expect(connections.ownerKey(p)).toBe('user:1');
  });
});

test.describe('proxy user without a local sign-in', () => {
  test('has no account, cannot create tokens, and keeps connections in the session', async () => {
    const p = await principal.resolvePrincipal({ headers: {}, session: {}, identity: proxyIdentity });
    expect(p.kind).toBe('external');
    expect(p.userId).toBeNull();
    expect(policy.isSuperAdmin(p)).toBe(false);
    expect(policy.capabilitiesOf(p)).not.toContain('tokens.create');
    expect(connections.storageFor(p, { guests: false })).toBe('session');
    expect(connections.ownerKey(p)).toBe('external:proxy:jdoe');
  });

  test('a local account that may no longer log in is ignored and marked stale', async () => {
    const req = { headers: {}, session: { uid: 99 }, identity: proxyIdentity };
    const p = await principal.resolvePrincipal(req);
    expect(p.userId).toBeNull();
    expect(p.username).toBe('jdoe');
    expect(req.staleSession).toBe(true);
  });
});

test.describe('bearer tokens behind the proxy', () => {
  const auth = { authorization: 'Bearer mmgis-unit-test-token-value' };

  test('a token acts for its creator, not the proxy user', async () => {
    const p = await principal.resolvePrincipal({ headers: auth, session: {}, identity: proxyIdentity });
    expect(p.kind).toBe('token');
    expect(p.userId).toBe(1);
    expect(p.username).toBe('admin');
  });

  test("a token inside another account's session is refused", async () => {
    const p = await principal.resolvePrincipal({ headers: auth, session: { uid: 2 }, identity: proxyIdentity });
    expect(p.kind).toBe('invalid_token');
  });

  test('an unknown token never falls back to the proxy identity', async () => {
    const p = await principal.resolvePrincipal({
      headers: { authorization: 'Bearer nope' }, session: {}, identity: proxyIdentity,
    });
    expect(p.kind).toBe('invalid_token');
    expect(p.authenticated).toBe(false);
  });
});

test.describe('AUTH_TOKENS=admins', () => {
  const viewer = { authorization: 'Bearer mmgis-unit-test-viewer-token' };
  const admin = { authorization: 'Bearer mmgis-unit-test-token-value' };
  test.afterEach(() => {
    delete process.env.AUTH_TOKENS;
    principal.invalidate();
  });

  test("a non-administrator's token stops working, and works again once allowed", async () => {
    expect((await principal.resolvePrincipal({ headers: viewer, session: {} })).kind).toBe('token');
    process.env.AUTH_TOKENS = 'admins';
    principal.invalidate();
    expect((await principal.resolvePrincipal({ headers: viewer, session: {} })).kind).toBe('invalid_token');
    process.env.AUTH_TOKENS = 'all';
    principal.invalidate();
    expect((await principal.resolvePrincipal({ headers: viewer, session: {} })).kind).toBe('token');
  });

  test("an administrator's token keeps working", async () => {
    process.env.AUTH_TOKENS = 'admins';
    principal.invalidate();
    const p = await principal.resolvePrincipal({ headers: admin, session: {} });
    expect(p.kind).toBe('token');
    expect(p.userId).toBe(1);
  });

  test('a former administrator keeps their tokens with only the access they have now', async () => {
    const row = bindingRows[0];
    const was = row.role;
    row.role = 'viewer';
    principal.invalidate();
    try {
      const p = await principal.resolvePrincipal({ headers: admin, session: {} });
      expect(p.kind).toBe('token');
      expect(policy.isSuperAdmin(p)).toBe(false);
      expect(policy.can(p, 'accounts.manage')).toBe(false);
      expect(policy.can(p, 'site.view')).toBe(true);
    } finally {
      row.role = was;
    }
  });
});

test.describe('websocket saved proxy identity', () => {
  const session = { proxyIdentity: { subject: 'jdoe', username: 'jdoe', groups: ['A', 7, null], session: 42 } };

  test('rebuilds a proxy identity from the session', () => {
    expect(savedProxyIdentity(session)).toEqual({
      provider: 'proxy', subject: 'jdoe', username: 'jdoe', email: null, groups: ['A'], session: '42',
    });
  });

  test('is ignored after logout, when empty, or when the proxy provider is off', () => {
    expect(savedProxyIdentity({})).toBeNull();
    expect(savedProxyIdentity(null)).toBeNull();
    expect(savedProxyIdentity({ proxyIdentity: { username: '' } })).toBeNull();
    process.env.AUTH_PROVIDERS = '["local"]';
    try {
      expect(savedProxyIdentity(session)).toBeNull();
    } finally {
      process.env.AUTH_PROVIDERS = '["proxy","local"]';
    }
  });
});

test.describe('MMGIS logout', () => {
  test('clears the saved proxy identity so cookie-only websockets stop working', () => {
    const { clearLoginSession } = require(path.join(root, 'plugins/core/auth/Local/routes.js'));
    const req = { session: { uid: 1, user: 'admin', proxyIdentity: { username: 'jdoe' } } };
    clearLoginSession(req);
    expect(req.session.proxyIdentity).toBeUndefined();
    expect(savedProxyIdentity(req.session)).toBeNull();
  });
});

test.describe('OIDC / JWT Bearer principal resolution', () => {
  test('resolves a linked (provider, subject) Bearer JWT to its User principal and replaces stale provider groups', async () => {
    const origFindOne = fakeModels.AuthIdentity.findOne;
    const origGroupMembers = fakeModels.AuthGroupMember.findAll;
    const origGroups = fakeModels.AuthGroup.findAll;
    const origBindings = bindingRows.slice();
    process.env.AUTH_PROVIDERS = '["oidc","local"]';
    fakeModels.AuthIdentity.findOne = async ({ where }) =>
      where.provider === 'oidc' && where.subject === 'oidc-sub-1' ? { user_id: 1 } : null;
    fakeModels.AuthGroupMember.findAll = async ({ where }) =>
      where.user_id === 1 ? [{ group_id: 10 }, { group_id: 11 }] : [];
    fakeModels.AuthGroup.findAll = async ({ where }) => {
      const all = [
        { id: 10, source: 'local', external_name: null },
        { id: 11, source: 'oidc', external_name: 'stale-group' },
        { id: 12, source: 'oidc', external_name: 'live-group' },
      ];
      if (where.id) return all.filter((g) => where.id.includes(g.id));
      if (where.source && where.external_name)
        return all.filter((g) => g.source === where.source && where.external_name.includes(g.external_name));
      return [];
    };
    bindingRows.push(
      { id: 101, role: 'data_admin', scope_type: 'global', subject_type: 'group', subject_id: '11' },
      { id: 102, role: 'mission_admin', scope_type: 'global', subject_type: 'group', subject_id: '12' }
    );
    try {
      const p = await principal.resolvePrincipal({
        headers: { authorization: 'Bearer header.payload.sig' },
        session: {},
        identity: {
          provider: 'oidc',
          subject: 'oidc-sub-1',
          username: 'admin',
          groups: ['live-group'],
          fromBearer: true,
          resolveLinkedUser: true,
        },
      });
      expect(p.kind).toBe('user');
      expect(p.userId).toBe(1);
      expect(policy.isSuperAdmin(p)).toBe(true);
      expect(p.groupIds).toEqual(expect.arrayContaining([10, 12]));
      expect(p.groupIds).not.toContain(11);
    } finally {
      fakeModels.AuthIdentity.findOne = origFindOne;
      fakeModels.AuthGroupMember.findAll = origGroupMembers;
      fakeModels.AuthGroup.findAll = origGroups;
      bindingRows.length = 0;
      bindingRows.push(...origBindings);
      process.env.AUTH_PROVIDERS = '["proxy","local"]';
    }
  });

  test('falls back to external principal when a verified Bearer JWT has no linked User', async () => {
    const origFindOne = fakeModels.AuthIdentity.findOne;
    fakeModels.AuthIdentity.findOne = async () => null;
    try {
      const p = await principal.resolvePrincipal({
        headers: { authorization: 'Bearer header.payload.sig' },
        session: {},
        identity: {
          provider: 'oidc',
          subject: 'unlinked-sub',
          username: 'guest-oidc',
          groups: [],
          fromBearer: true,
          resolveLinkedUser: true,
        },
      });
      expect(p.kind).toBe('external');
      expect(p.userId).toBeNull();
      expect(policy.isSuperAdmin(p)).toBe(false);
    } finally {
      fakeModels.AuthIdentity.findOne = origFindOne;
    }
  });

  test('fails closed as invalid_token when a Bearer JWT was rejected (req.identity is null)', async () => {
    const p = await principal.resolvePrincipal({
      headers: { authorization: 'Bearer bad.jwt.token' },
      session: { uid: 1 },
      identity: null,
    });
    expect(p.kind).toBe('invalid_token');
    expect(p.authenticated).toBe(false);
  });

  test('fails closed as invalid_token when a Bearer JWT belongs to another user than the session', async () => {
    const origFindOne = fakeModels.AuthIdentity.findOne;
    fakeModels.AuthIdentity.findOne = async () => ({ user_id: 2 });
    try {
      const p = await principal.resolvePrincipal({
        headers: { authorization: 'Bearer header.payload.sig' },
        session: { uid: 1 },
        identity: {
          provider: 'oidc',
          subject: 'oidc-sub-2',
          username: 'other',
          groups: [],
          fromBearer: true,
          resolveLinkedUser: true,
        },
      });
      expect(p.kind).toBe('invalid_token');
      expect(p.authenticated).toBe(false);
    } finally {
      fakeModels.AuthIdentity.findOne = origFindOne;
    }
  });
});
