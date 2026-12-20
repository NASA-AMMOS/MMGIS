---
title: Setup
slug: setup
sidebar:
  order: 1
description: "Deployment, environment configuration, adjacent geospatial services, LDAP, and native MCP server setup for MMGIS."
---

Guides for deploying, configuring, and operating an MMGIS instance.

| Guide | What It Covers |
| --- | --- |
| [Installation](/MMGIS/setup/installation/) | Local Node.js + PostGIS setup, Docker Compose, and Reference Mission blueprints. |
| [ENVs](/MMGIS/setup/envs/) | Complete reference of MMGIS environment variables, auth providers, and security flags. |
| [Auth Providers](/MMGIS/auth-providers/) | Configuring `SITE_ACCESS` and pluggable `AUTH_PROVIDERS` (`local`, `oidc`, `proxy`, [LDAP](/MMGIS/auth-providers/ldap/)). |
| [Adjacent Servers](/MMGIS/adjacent-servers/) | Integrating STAC, TiTiler, TiTiler-pgSTAC, TiPG, and custom proxied services. |
| [MCP Server](/MMGIS/mcp/) | Enabling the native Streamable HTTP `/api/mcp` server for AI-assisted mission administration. |
