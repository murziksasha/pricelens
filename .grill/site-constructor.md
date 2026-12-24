# Grill: working site constructor
Date: 2026-12-14

## Intent
An admin adds a new shop, or adjusts an existing one, without writing an adapter. A normal PriceLens search then returns at least five rows from that site: title, price in hryvnia, and a working link. A shop row is a product card. An aggregator row is an offer: shop name, price, link to the offer.

## Constraints
- The page must be one the server can open with no login and no captcha, and it must repeat a card that contains a price.
- The same settings exist for a new site and for a site already in the catalogue.
- A built-in adapter keeps serving search until a constructor preview has produced five valid rows and the admin confirms. Rollback returns the built-in adapter.
- Copy stays in ru/uk/en. Extraction stays ranked strategies (ADR-0002). SSRF checks on constructor URLs stay.
- Pagination, the detail page, and self-healing wait until the first results page is stable.

## Key decisions
- Decision: the win condition is five confirmed rows on the first page inside a normal search. Reason: that is the daily buying loop. Alternative considered: shipping the whole FR-CON wizard, including pagination and self-heal, before any new site works.
- Decision: the settings are a stored profile with three groups (fetch, card, search participation), not a free-form selector IDE. Reason: those knobs change whether a repeating price card becomes a row. Alternative considered: a large box of raw CSS and request fields as the primary UI.
- Decision: row kind is product, offer, or classified. Reason: Hotline, EK, and Price.ua list another shop's price, while OLX lists an ad. Alternative considered: one card shape for every site.
- Decision: an offer link may leave the aggregator domain. Reason: the useful link is the shop offer. A product or classified link stays on the site domain. Alternative considered: requiring every URL to match the site domain.
- Decision: an offer must not take over an existing listing that already uses that URL. Reason: `Listing.url` is unique, and a later shop search would otherwise move `siteId`. Alternative considered: last writer wins.

## Surfaced assumptions
- "Any search task" means variance inside an HTML or embedded-JSON results page, covered by the agreed knobs.
- Login walls, captchas, and feeds with no HTML card are outside this iteration.
- Hotline and EK.ua are already built in. The new aggregator in the proof set is Price.ua. Hotline and EK are re-opened in the constructor to prove the existing-site path.
- National chains may answer with a challenge page. A challenged site is swapped for the next reserve shop. The constructor does not grow a bypass.

## Open questions
- Which of Comfy, Foxtrot, and Allo return a usable card on HTTP, which need Playwright, and which answer with a challenge. Settled only by a live fetch during implementation.

## Out of scope
Pagination, detail-page mapping, expanding self-heal, solving captchas, logging in, infinite-scroll apps, Google Shopping as a constructed site, and rewriting the sixteen built-in adapters.
