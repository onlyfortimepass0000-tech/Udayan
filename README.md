# Udayan · Class Coins

Loyalty coins, attendance and show-night crowd capture for Udayan Art & Music Avenue (Hiranandani Estate, Thane).

| Surface | URL |
| --- | --- |
| Student wallet | `/#/` |
| Owner panel (default PIN **1234** — change it in Settings) | `/#/owner` |
| Show-night quiz, one QR per musician | `/#/show/<CODE>` |

## How it fits together
- **Frontend**: vanilla JS + CSS, bundled by `node build.mjs` into `public/` (committed, so Vercel needs no build).
- **Backend**: PostgreSQL functions in an isolated `udayan` schema (`db/01_schema.sql`, `db/02_functions.sql`), called through Supabase's `/rest/v1/rpc/udayan_*`. Tables have RLS on and no policies — nothing is readable except through those functions.
- **Runtime config**: `config.json` (`apiUrl`, `anonKey`, optional `proContact` WhatsApp number for the locked "Full version" buttons).
- **Keep-alive**: `api/ping.js` runs daily via `vercel.json` so the free Supabase project doesn't pause.

## Develop
```
npm install
bash dev/reset-db.sh      # local Postgres with the schema
node dev/server.mjs       # http://localhost:5173 (stands in for Supabase)
bash db/test-local.sh     # database tests
node dev/e2e.cjs          # browser end-to-end run
```

## Remove it from Supabase
`drop schema udayan cascade;` then drop the `public.udayan_*` functions.
