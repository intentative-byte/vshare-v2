# Card 4 revision package: `asking-for-your-own-data`

**Status: prepared, tested locally, not applied to any hosted project.**

The source link on the card is dead, and its second claim is not on the
replacement page. Until now no control could change a card's link, so this could
not have been applied. Migration `20261226160000_revise_card_source.sql` adds one.

| Field | Value |
|---|---|
| Title | How to ask an organisation what it knows about you *(unchanged)* |
| **Summary** | The UK government's short guide to asking an organisation what personal data it holds about you: who to write to, how quickly it has to reply, and when it can take longer. Useful whether you are asking for yourself or building a product that has to answer. |
| Takeaway 1 | You can ask any organisation for a copy of the personal data it holds about you. *(unchanged)* |
| **Takeaway 2** | An organisation must give you a copy of your data within one month of your request, or up to three months if the request is complex. |
| Next step | Pick one service you use and find its route for making a data request. *(unchanged)* |
| **Publisher** | GOV.UK |
| **Source link** | `https://www.gov.uk/data-protection/find-out-what-data-an-organisation-has-about-you` |

The page was read again on 2026-12-26: a copy "as soon as possible", within one
month at most, and up to two further months for particularly complex or multiple
requests. A reviewer still has to confirm this against the page.

## Applying it, when the owner says so

1. As a moderator, open the card from `/admin/queue` and choose **New version**.
2. Change the four bold fields and save.
3. It stays a draft. Earlier approvals and the link check stop counting. Check the
   link (`node scripts/check-links.mjs --slug=asking-for-your-own-data`), then
   review and publish as separate steps.

Proof: `supabase/tests/cases/325_card4_revision_contract.sql`, and the last test in
`tests/e2e/editorial-authenticated.spec.ts`, which makes the change through the page.
Card 7's package is `VSHARES_PHASE10_19_CARD7_REVISION.md`.
