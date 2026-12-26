# Card 7 correction: `setting-up-a-business-uk`

**Status: prepared, tested locally, not applied to any hosted project.** The
original of this note was in a local commit that was lost with its container. It
is rebuilt here from the findings in `VSHARES_PHASE10_18_FIRST_RELEASE_PREP.md`.

## What is wrong

Takeaway 2 says registration deadlines start from trading, not incorporation.
GOV.UK says company owners must register the company before they start trading.

## The corrected revision (one new version)

| Field | Value |
|---|---|
| Title | The actual steps to set up a business in the UK *(unchanged)* |
| Summary | The official starting point for setting up in the UK: choosing a structure, registering, and the records you have to keep. It answers the administrative questions that are easy to get wrong and expensive to fix later. *(unchanged)* |
| Takeaway 1 | The legal structure you choose changes your tax and your personal liability. *(unchanged)* |
| **Takeaway 2** | **When you must register depends on your business structure: a sole trader can start trading before registering for Self Assessment, but a limited company must be registered before it starts trading.** |
| Next step | Decide whether you would be a sole trader or a limited company, and write down why. *(unchanged)* |
| Source | GOV.UK, no named author *(unchanged)* |

## Applying it, when the owner says so

1. Sign in as a moderator and open the card from `/admin/queue` (find it by slug; ids differ per project).
2. Choose **New version**, replace takeaway 2 only, save.
3. The card stays a draft. Any earlier approval stops counting. Link check, review and publication remain separate steps.

`supabase/tests/cases/320_card7_revision_contract.sql` proves exactly that,
including that version 1 and every other card stay as they were.

**Prerequisite found since:** no decision can be recorded on a hosted project
until migration `20261226100000_editorial_ledger_core_hash.sql` is applied.
