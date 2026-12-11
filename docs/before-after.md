# One learning: a quote that was not in the source

Same case (packet VN-002), same model, same code. One prompt rule differs between v1 and v2.
Both runs are genuine Gemini output; the full traces are linked below.

## Source text

> ...Maintenance starts at $95 per visit, minimum two visits per month. **Irrigation repairs require a
> separate quote.** Rates effective December 1, 2026...

## The prompt change (`server/agent.ts`)

| Version | Rule about quotes |
|---|---|
| v1 | "Every quote and source must be copied verbatim from the packet." |
| v2 | "Every quote and source must be one unbroken passage copied character for character from the packet. Never join separate sentences." |

## Before and after: quote cited for the maintenance price

**v1** ([trace](traces/VN-002-v1.json)) joined two sentences and dropped the one between them:

> "Maintenance starts at $95 per visit, minimum two visits per month. Rates effective December 1, 2026."

The server's citation check flagged it: *"The cited text was not found in the original source."*

**v2** ([trace](traces/VN-002-v2.json)) quoted an unbroken passage, and no citation flag was raised:

> "Maintenance starts at $95 per visit, minimum two visits per month. Irrigation repairs require a separate quote. Rates effective December 1, 2026."

## The reviewer correction

Saved by the API ([full row](traces/correction-VN-002.json)). It was made on the fixture replay of the
v1 output, so it can be reproduced without a key.

| | |
|---|---|
| Original suggestion | quote: "Maintenance starts at $95 per visit, minimum two visits per month. Rates effective December 1, 2026." |
| Corrected value | quote: "Maintenance starts at $95 per visit, minimum two visits per month." |
| Source | the quotes the model cited for the pricing lines |
| Reason | The quote joined two separate sentences and skipped the one between them, so it is not in the source. |
| Actor / time | `staff`, 2026-12-11T03:35:51Z |

## Why it helped

A reviewer trusts a quote because it looks copied. "Verbatim" left room to copy two real fragments and
join them. Saying what a quote must be (one unbroken passage) and what not to do removed that.
The deterministic citation check is what caught it, and it stays in place whatever the prompt says.

## What remains unproven

- One run per version on one packet. The model is not deterministic: v1 on VN-001
  ([trace](traces/VN-001-v1.json)) produced no broken quote.
- v2's quote is valid but wider than needed: it includes the irrigation sentence. The check proves a quote
  exists in the source, not that it is the right or the tightest support for the value.
- No evaluation set, so a regression on other packets would not be noticed.

## Reproduce without a key

Sign in as `vendor-b`, submit VN-002 in **Fixture** mode with prompt **v1**, then open it as `staff`:
the citation flag is there. Fix the source quote, save with a reason, and see it in Correction history.
Submit the same text with **v2**: no flag.

With a key: `npm run trace -- VN-002 v1` (overwrites the recorded trace).
