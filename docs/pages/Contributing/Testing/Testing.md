---
title: Testing & CI
slug: contributing/testing
sidebar:
  order: 5
description: "Running MMGIS Playwright unit and end-to-end tests, plugin CI suites, and PostGIS test database safety rules."
---

MMGIS uses **Playwright** for unit, end-to-end, and backend API/MCP integration tests. Per-plugin CI scripts verify core and external plugins.

## Test Commands

| Command | What It Runs |
| --- | --- |
| `npm test` | All configured Playwright tests |
| `npm run test:unit` | Playwright unit tests without database or server startup |
| `npm run test:e2e` | Full Playwright end-to-end suite |
| `PLAYWRIGHT_TEST_UNIT_ONLY=true npx playwright test <spec>` | Focused Playwright unit/route spec without launching a full browser stack |
| `npm run test:plugins:ci -- <plugin-path>` | Plugin-specific CI harness (e.g. `plugins/core/auth/Ldap ldaps`) |
| `npx eslint <files>` | ESLint check |

### Focused MCP Unit Tests

```bash
PLAYWRIGHT_TEST_UNIT_ONLY=true npx playwright test plugins/core/backend/Mcp/tests/mcp.spec.js
```

### Documentation Build Check

```bash
cd docs && npm run build
```

## Test Database Safety Rules

Integration and E2E tests require dedicated PostgreSQL/PostGIS credentials separate from any production database:

- Set `DB_USER_TEST` and `DB_PASS_TEST` in `.env` — test runners intentionally refuse to fall back to `DB_USER` / `DB_PASS`.
- Automated test setup only targets the hardcoded `mmgis-test` and `mmgis-stac-test` databases and aborts if `NODE_ENV === "production"`.
- Never run `DROP DATABASE` in application code or remove the production safety guards in `tests/global-setup.js` and `tests/test-db-clean.js`.
