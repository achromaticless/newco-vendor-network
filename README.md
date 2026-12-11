# NewCo Vendor Network

A local prototype that turns a messy vendor packet into a record staff can trust:
**intake → AI draft → staff review and correction → approval → approved-vendor list.**

AI only drafts. A person verifies the evidence and approves.

## Run it

Requires Node 24 or newer.

```bash
npm install
npm run seed     # resets the database: 3 vendors, 3 users, the VN-003 sample record
npm start        # builds the UI, serves http://localhost:3001
npm test         # 7 tests, no API key needed
npm run typecheck
```

| User | Password | Can |
|---|---|---|
| `vendor-a` | `demo-vendor-a` | submit and read vendor-001's records |
| `vendor-b` | `demo-vendor-b` | submit and read vendor-002's records |
| `staff` | `demo-staff` | review, correct, verify evidence, approve |

Sample packets are in `data/vendor_packets.json`.

## Model configuration

Without a key, choose **Fixture** at intake: deterministic output, labeled `SIMULATED`, for the three
sample packets. For the live model, copy `.env.example` to `.env`:

```
GEMINI_API_KEY=your-key
GEMINI_MODEL=gemini-3.5-flash
PORT=3001
```

## How it works

```
web/      React + TypeScript (Vite)
server/   Express API · policy.ts (validation and approval rules, no AI)
          agent.ts (Gemini) · db.ts (SQLite via node:sqlite)
test/     automated tests
data/     policy and sample packets
docs/     before/after learning, genuine model traces, architecture diagram
```

**Product agent (Gemini).** The model gets two narrow tools and chooses which to call:
`check_credential_expiry` and `submit_draft`. It cites a quote for each field and flags missing or
conflicting information. The server checks that every quote really appears in the source.
Genuine traces: [`docs/traces/`](docs/traces/), for example [VN-003](docs/traces/VN-003-v2.json).

## Key decisions

- **Approval is plain code, not AI.** `approvalBlockers()` returns the reasons a record cannot be
  approved. Testable, explainable, and a persuasive packet cannot talk its way past it.
- **Packet text is untrusted.** It is delimited in the prompt, the model has no approve or verify tool,
  and verification can only be set by a staff session. One live injection attempt was ignored
  ([trace](docs/traces/injection-check.json)).
- **Pricing is a list of lines**, each with basis, amount (or none), unit, minimum, qualifiers and
  source quote. A "quote required" line cannot hold an amount.
- **Permissions live in the API.** The vendor comes from the session, never the request body.
  Another vendor's record returns 404.
- **A model failure never loses the packet.** It is saved with an empty draft for manual entry.
- **Editing resets trust.** Changing evidence drops its verification and any approval.
- **Few dependencies.** Express, React, Vite; built-in SQLite, test runner and `fetch`.

**Adding a category:** add it to `service_categories` in `data/demo_policy.json`, and to
`license_required_categories` if it needs a license. The prompt, the validation and the form read
from there. A category needing a new kind of credential would also need a field and a rule.

## Assumptions

- The evaluation date is fixed at **December 8, 2026**; an expiry date is valid through that day.
- Only HVAC requires a license.
- A reference or a vendor's claim is not verification.
- Vendors submit their own packets; staff only review.

**To validate with the client:** does the office also receive packets by email or phone and need to
enter them on a vendor's behalf?

**Deliberately left out:** vendor onboarding. Vendors are seeded. In production, staff would create
the vendor and invite its contact; open self-registration would let anyone claim to be a company.

## One learning

With prompt v1 the model joined two separate sentences into one "quote". The citation check flagged
it, a reviewer corrected it, and prompt v2 added one rule. Before, after, the saved correction, and
what remains unproven: [`docs/before-after.md`](docs/before-after.md).

## Test results

```
✔ 1. a vendor cannot access another vendor or approve a record
✔ a model failure keeps the source and leaves an empty draft for manual entry
✔ 2. pricing basis and qualifiers survive extraction and saving
✔ 2b. recorded real model output keeps basis and qualifiers, with citations found in the source
✔ learning: the v1 broken quote is flagged, the staff correction is saved, and v2 does not repeat it
✔ 3. missing or expired required credentials block approval
✔ demo sessions identify the user, and the database enforces one vendor per vendor user
ℹ tests 7   ℹ pass 7   ℹ fail 0
```

## Known gaps

- Demo authentication only: shared public passwords (stored as salted scrypt hashes), sessions never
  expire, no rate limiting.
- The citation check proves a quote exists, not that it supports the value.
- The model was run a handful of times on three packets. There is no evaluation set.
- No retry when the model is overloaded or rate-limited (both happened); the fallback is manual entry.
- Vendors cannot edit or resubmit; each submission is a new record.
- No automated UI tests. The flow was checked by hand in the browser; keyboard-only use was not
  tested end to end.

## Next three priorities

1. **Real authentication and vendor onboarding:** proper logins, invitations, and letting staff submit
   an intake on behalf of a vendor (for packets received by phone or email).
2. **A small evaluation set,** so a prompt change is checked against every case, not just the one it fixes.
3. **Evidence documents with expiry reminders,** instead of typed references.

## How coding agents helped

This is separate from the product agent above. I used Claude Code (and an earlier planning draft from Grok).

| Area | Task | Result | My verification or decision |
|---|---|---|---|
| Planning / design | Project structure, data model, UI design | Architecture and database diagrams, screen mockups | I reviewed the structure, diagrams and design. I noticed `vendor_id` linked to nothing, so we added a `vendors` table, foreign keys and a constraint |
| Implementation | API, product agent, UI, built in blocks | One commit per block | I reviewed the code and approved each block before the next |
| Testing | The three required outcomes and the fallback | 7 automated tests | I ran the tests and tried the flow in the browser, including a live model run |
| Review | Second-model review of the changes | Found that a partial edit could erase a record | The fix is covered by a test, which I ran with the rest |
| Handoff | README and Loom outline | This document | I set the structure, the priorities and the time reported |

**A suggestion I rejected:** the agent designed staff intake "on behalf of" a vendor. The brief does not
ask for it and it adds a permission special case, so I removed it.

**Edit-and-check trace:**

```
Review finding:  PUT /records/:id with only { reason } blanked every field.
Edit:            merge the sent fields onto the current draft; reject a request without "draft".
Check:           new assertions: no draft -> 400, partial draft keeps all other fields.
Result:          npm test passes (commit 9712ee1).
```

## Time spent

About **4 hours** on December 10, from about 18:00 to 21:45 CST: planning, design, implementation
(including a first attempt that we discarded), tests and this README. The Loom recording is extra.
