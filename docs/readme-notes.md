# Notes for the README

## Feature deliberately left out: vendor onboarding
Vendors are seeded, as the brief requires no signup. In production, staff would create the
vendor and send an invite to its contact. Self-registration would stay out, so nobody can
claim to be a company without staff confirming it.
The data model already supports it: one row in `vendors`, one in `users`, plus a staff screen.

## Time log
- Dec 10, ~19:25 CST: started (planning, a first implementation that was discarded, redesign).
- Block 1 (setup, database, seed, demo sessions) done Dec 10.

## Coding-agent evidence (collect as we go)
- Planning/design: the agent's schema had `vendor_id` as free text. I noticed it linked to nothing;
  we added a `vendors` table, foreign keys and a one-vendor-per-user CHECK.
- Testing (block 1): a test asserts that the database rejects a staff user with a vendor, a vendor
  user without one, and an unknown vendor id.
- Changed suggestion: an earlier AI plan proposed Hono, Vitest and `@google/genai`. We use Express,
  `node:test` and plain `fetch`: fewer dependencies for the same result.
