---
title: Testing & CI
slug: contributing/testing
sidebar:
  order: 5
description: "Running MMGIS Jest unit tests, Playwright E2E tests, plugin CI suites, and PostGIS test database safety rules."
---

MMGIS uses **Jest** for unit tests, **Playwright** for end-to-end and backend API/MCP integration tests, and per-plugin CI scripts for external/core plugin verification.

## Test Commands

| Command | What It Runs |
| --- | --- |
| `npm test` | Jest unit test suite |
| `npm run test:e2e` | Full Playwright end-to-end suite |
| `PLAYWRIGHT_TEST_UNIT_ONLY=true npx playwright test <spec>` | Focused Playwright unit/route spec without launching a full browser stack |
| `npm run test:plugins:ci -- <plugin-path>` | Plugin-specific CI harness (e.g. `plugins/core/auth/Ldap ldaps`) |
| `NODE_ENV=test npx eslint <files>` | ESLint check (requires `NODE_ENV=test` for `babel-preset-react-app`) |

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
