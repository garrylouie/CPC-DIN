# CPC-DIN (rebuild)
Phase 1: Mine Production data entry (trip tickets, ticket booklets, monthly production) + master data. No dashboards.
- `tools/gen.py` is the single data model. Run it to regenerate `db/migrations/001_foundation.sql` and `mobile/js/schema.js`. Adding a table or field = edit gen.py, run it, apply a new migration.
- `mobile/` is the app; copy its contents to `github_pages_upload/` and upload that folder.
- Tests: `python3 -m pytest tests -q` (Supabase is mocked).
- Server: Supabase project `ssopqtkvsqkndzgfhgnw` (Singapore). The first account that signs in becomes admin (`claim_admin()`); turn off public sign-ups after that.
