# src/test

- The database tests (`*_DB_TEST=1`) make and delete data, so they only run against a database on this computer: `refuseLiveDatabase` (`src/test/local-only.ts`) stops them while `SUPABASE_URL` or `VITE_SUPABASE_URL` points anywhere else. Why: the project's own settings are the live café's.
