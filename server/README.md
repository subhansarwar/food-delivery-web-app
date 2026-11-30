# server/

There is intentionally **no custom backend server** in this repository.

Pyrex Distribution Pro uses **Supabase** (managed PostgreSQL + Auth + Storage + Realtime) as its backend, accessed directly from the Next.js app in [`../client`](../client) and, later, from the Flutter mobile app. Everything backend-related lives with the Next.js project:

| What | Where |
|---|---|
| Database schema (tables, enums, constraints, views) | [`client/supabase/migrations/0001_schema.sql`](../client/supabase/migrations/0001_schema.sql) |
| Row-level security policies | [`client/supabase/migrations/0002_rls.sql`](../client/supabase/migrations/0002_rls.sql) |
| Atomic business functions (RPC: stock transfers, order confirmation, payments, returns, settlements, GPS ingest) | [`client/supabase/migrations/0003_functions.sql`](../client/supabase/migrations/0003_functions.sql) |
| Shared web/mobile data contract | [`client/docs/data-contract.md`](../client/docs/data-contract.md) |
| Supabase client (optional, env-driven) | [`client/src/lib/supabase/client.ts`](../client/src/lib/supabase/client.ts) |
| Gateway that maps app commands to RPCs | [`client/src/repositories/supabase-gateway.ts`](../client/src/repositories/supabase-gateway.ts) |

## Current state

- The **demo does not need a backend**: all data is generated and stored in the browser (IndexedDB) so it runs with `npm run dev` and no credentials.
- The SQL migrations are a **proposal for review**. They have not yet been applied to a live Supabase project, so expect to iterate on them when the project is provisioned.

## Going to production (summary)

1. Create a Supabase project; run the three migrations with the Supabase CLI (`supabase db push`).
2. Seed `doc_sequences`, `app_settings`, warehouses and territories; create users in Supabase Auth and rows in `users` with their role.
3. Create private Storage buckets `delivery-proofs` and `return-evidence`.
4. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `client/.env.local` (anon key only).
5. Switch the app's gateway from `localGateway` to `createSupabaseGateway(getSupabaseClient())` and move read hooks to TanStack Query over Supabase.

If server-side jobs are needed later (nightly expiry sweep, scheduled alert e-mails, routing-API calls), add them as **Supabase Edge Functions** or `pg_cron` jobs rather than a separate server.
