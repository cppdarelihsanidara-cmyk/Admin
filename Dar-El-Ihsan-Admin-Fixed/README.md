# Dar El Ihsan — Administration Portal (Admin)

Independent, production-ready Administration PWA for Dar El Ihsan (`المركز النفسي البيداغوجي لذوي الإحتياجات الخاصة دار الإحسان`, El Atteuf, Ghardaia).

## Commands
- `npm run check` — Syntax & isolation verification (verifies zero Parents-only files).
- `npm run build` — Builds clean production output in `dist/` using an explicit Admin allowlist.

## Backend
Connects to the shared Dar El Ihsan Supabase project (`cms-config.js`). Do not expose service-role keys or private secrets in frontend files.
