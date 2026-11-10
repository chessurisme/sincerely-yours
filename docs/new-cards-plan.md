# New cards — plan

Fourteen new kinds of card, plus four new sites for cards the app already
has. This plan says what each card shows, where its facts come from, and
which files change. Nothing here is built yet.

Left out on purpose: the daily question card and the sketch card.

## The list

| # | Card | Kind | New type name | Done words |
|---|---|---|---|---|
| 1 | Event | link, page data | `event` | Already went / Went |
| 2 | Place | link, page data | `place` | Already visited / Visited |
| 3 | Real estate | link, page data | `listing` | Already toured / Toured |
| 4 | Podcast episode | link | `podcast` | Already listened / Listened |
| 5 | TV show | link, page data | `tv` | Already watched / Watched |
| 6 | App | link, page data | `app` | Already tried / Tried |
| 7 | Game | link, page data | `game` | Already played / Played |
| 8 | Course | link, page data | `course` | Already finished / Finished |
| 9 | Job post | link, page data | `job` | Already applied / Applied |
| 10 | Research paper | link | `paper` | Already read / Read |
| 11 | Design | link | `design` | Already seen / Seen |
| 12 | Code | note, from the text | `code` | — |
| 13 | Contact | note, from the text | `contact` | — |
| 14 | Table | note, from the text | `table` | — |
| 15 | Countdown | note, from the text | `countdown` | — |

New sites for cards that already exist:

| Site | Card it becomes |
|---|---|
| GitLab | `repo` (like GitHub and Bitbucket) |
| GitHub Gist | `code` (card 12), or `repo` for a gist with many files |
| Hacker News | a conversation card (like `reddit`) — new type `hn` |
| Stack Overflow / Stack Exchange | a conversation card — new type `stack` |

## The steps every new type takes

Each card goes through the same places. The rest of this plan only says
what is different for each one.

1. **Name it.** In `src/models/card-types.js`: add it to `CARD_TYPES` (link
   cards) or `NOTE_TYPES` (note cards), give it a `TYPE_LABEL`, a Lucide icon
   in `PATHS`, and search words in `TYPE_ALIASES` (`type:house` → `listing`).
2. **Keep its details.** A link card keeps one object of details named after
   it (`event`, `place`, `listing`, …). Add the name to `DETAIL_KEYS` in
   `src/models/note-schema.js`, or a backup will drop it.
3. **Spot it.** Link cards: in `src/services/link-cards/links.js` (by the
   address), or in `structuredCard()` in `src/services/link-cards/web.js`
   (by the page's own JSON-LD). Note cards: in `cardType()` in
   `src/models/note.js`, next to palette and quote.
4. **Fetch it.** Add a branch in `fetchCard()` in
   `src/services/link-cards/fetch-card.js` when it has its own fetcher.
5. **Tell Firecrawl about it.** Add it to `CARD_TYPES` and `EXTRA` in
   `api/_firecrawl-schemas.js`, so a page with no JSON-LD still comes back
   with the right fields.
6. **Draw the card.** In `src/views/cards/`, and hook it into
   `src/views/cards/card.js` (add its `card--…` class to the list it clears).
   One stylesheet in `src/styles/`.
7. **Show it in the reader.** The line of facts under the title goes in
   `src/views/reader/metadata.js` (like the recipe's "1 hr · Serves 4").
8. **Done words.** In `doneWords()` in `src/models/note.js`.
9. **Cover.** Say in `canChangeCover()` whether its picture can be swapped.
10. **Test it.** A `tests/<type>.test.js` with saved page data (no network),
    run by `npm test`.

## Shared work first

Most link cards here are read from the page's schema.org JSON-LD, the same
way recipes and products are now (`src/services/link-cards/structured.js`).
Do this once before the cards:

- **One reader per type.** `recipeFromLd()` and `productFromLd()` are the
  pattern: `eventFromLd()`, `placeFromLd()`, `listingFromLd()`, and so on,
  each returning `null` when the page doesn't say enough.
- **A table of types.** Turn the two `if` blocks in `structuredCard()` into a
  list of `{ ld: ["Event", "MusicEvent", …], from: eventFromLd, build }`
  rows, tried in order. Then each new card is one row.
- **Shared helpers:** an address as one line (`PostalAddress` → "12 Rose St,
  Makati"), a price with its currency (already in the product card — move it
  to `src/utils/formats.js`), a date and time range ("Sat, Dec 20 · 7–10 PM").
- **`guessType()`** in `web.js` learns the new words too, so Firecrawl gets
  the right questions when there's no JSON-LD.

## The cards

### 1. Event

- **From:** JSON-LD `Event` and its kinds (`MusicEvent`, `SportsEvent`,
  `TheaterEvent`, `Festival`, …). Eventbrite, Luma, Meetup and most ticket
  sites have it.
- **Keeps:** `event: { start, end, venue, address, online, organizer, price, currency, status }`.
- **Card:** a ticket stub. The date as a big day number and month on the
  left, the name and place on the right, a torn edge between them. A
  cancelled event is crossed out (`EventCancelled`).
- **Reader:** "Sat, Dec 20 · 7–10 PM · Smart Araneta". Buttons: "Add to
  calendar" (an `.ics` file made in the browser, no server) and "Open map".
- **Extra:** a past event shows "Was on Dec 20"; until then, "In 12 days".

### 2. Place

- **From:** Google Maps and Apple Maps links (name from the address itself,
  then the page), Yelp, TripAdvisor, and JSON-LD `Place`, `LocalBusiness`,
  `Restaurant`, `TouristAttraction`.
- **Keeps:** `place: { address, lat, lng, rating, reviews, priceRange, hours, phone, category }`.
- **Card:** the place's photo with a pin and its name; the rating as stars.
  No photo: a plain card with the pin icon and address.
- **Reader:** address, hours, phone. "Open in Maps" button. No map picture
  in the first version (no map library in the app, and map tiles need a
  service); a small map can come later.
- **Watch out:** Google Maps pages are hard to read from a server. Read the
  name and `@lat,lng` from the link first; the page is extra.

### 3. Real estate

A house, flat, condo or lot for sale or for rent.

- **From:** JSON-LD `RealEstateListing`, `Residence`, `House`,
  `SingleFamilyResidence`, `Apartment`, `Accommodation`, with an `Offer` for
  the price. Sites: Zillow, Redfin, Realtor.com, Rightmove, Zoopla,
  Property24, Lamudi, Dot Property, and local agents' sites.
- **Keeps:** `listing: { deal: "sale" | "rent", price, currency, per, beds, baths, floorArea, lotArea, unit, address, propertyType, agent, images }`.
  `per` is "month" for a rent.
- **Card:** the best photo, with a price tag in the corner ("₱25,000/mo" or
  "₱8.5M") and one line of facts with small icons: 3 beds · 2 baths · 120 m².
- **Reader:** the photos as a carousel (like a product's, `slides`), the
  facts, the address, the agent, and an "Open listing" button.
- **Notes:**
  - Big sites (Zillow, Realtor.com) often turn servers away. Firecrawl is
    the fallback, with a `listing` schema in `api/_firecrawl-schemas.js`.
  - Listings go away when sold. Keep the photos in the note as files, the
    way social posts do (`models/social.js`), so the card still works later.
  - Areas: keep the number and its unit as given (m², sq ft); don't convert.
  - Search: `type:house`, `type:home`, `type:property`, `type:rent` → `listing`.

### 4. Podcast episode

- **From:** Spotify `/episode/` and `/show/` links, Apple Podcasts links, and
  JSON-LD `PodcastEpisode` / `PodcastSeries` on other sites.
- **Keeps:** `podcast: { show, episode, number, length, publishedAt, audio }`.
- **Card:** drawn as a CD like a song (`isSongLink`), with the show's art and
  a small mic mark, so it sits well on the shelf.
- **Reader:** plays in the corner player (`controllers/music-player.js`)
  when there's an open audio file; otherwise the service's own player, like
  Spotify songs now.
- **Where:** next to the services in `src/services/link-cards/music.js`.

### 5. TV show

- **Now:** a `TVSeries` page already becomes a `movies` card
  (`fetchMovie()` in `src/services/link-cards/media.js`).
- **Change:** give it its own `tv` type when the page says `TVSeries` or
  Wikidata says it's a series. Keep `movie` details and add `seasons`,
  `episodes`, `network`, and the years it ran ("2019–2023").
- **Card:** the same poster on film stock, with a "Series" tag.
- **Watch out:** old `movies` cards that are series stay `movies`; only new
  ones change. `type:movie` should still find both, so add `tv` to that search.

### 6. App and 7. Game

- **From:** App Store, Google Play, Steam, itch.io, and JSON-LD
  `SoftwareApplication`, `MobileApplication`, `VideoGame`.
- **Keeps:** `app: { platform, developer, price, currency, rating, category, screenshots }`.
  A game uses the same object under `game`, plus `genres`.
- **Card:** the round-cornered app icon, big, on a soft color taken from it
  (`controllers/reader/picture-colors.js` already does this), name and
  maker under it. A game card shows its wide header picture instead.
- **Reader:** screenshots as a carousel, price, rating.

### 8. Course

- **From:** JSON-LD `Course` (Coursera, edX, Udemy, Khan Academy, many school
  sites).
- **Keeps:** `course: { provider, teacher, lessons, length, level, price, currency }`.
- **Card:** like a webpage card with a cover, plus a "12 lessons · 6 hrs" line.

### 9. Job post

- **From:** JSON-LD `JobPosting` (LinkedIn jobs, Indeed, most hiring sites —
  Google asks for it, so it's common).
- **Keeps:** `job: { company, logo, place, remote, pay, currency, per, kind, postedAt, closesAt }`.
- **Card:** company logo and name, the job title big, then "Remote · Full
  time · ₱60–80k/mo".
- **Reader:** the job text, cleaned like an article, and "Closes Dec 1" when
  the page says so.

### 10. Research paper

- **From:** arXiv links (`arxiv.org/abs/…`, `/pdf/…`), DOI links
  (`doi.org/…`), and pages with `citation_*` meta tags (most journals).
- **How:** arXiv has a free API; a DOI can be looked up free on Crossref
  (`api.crossref.org`). Both may need adding to the allowed hosts in
  `api/article.js` / `api/_safe-fetch.js`.
- **Keeps:** `paper: { authors, journal, year, doi, arxiv, pdf, abstract }`.
- **Card:** a page of text like an article (`isTextPage`), title and authors
  at the top.
- **Reader:** the abstract, then "Read the PDF", which saves it as a document
  card (`fetchPdf()` in `files.js` already does that).

### 11. Design

- **From:** Figma file links, Dribbble shots, Behance projects.
- **How:** Figma has a public oEmbed (thumbnail and name, no sign-in);
  Dribbble and Behance pages have `og:image` and their pictures.
- **Keeps:** `design: { tool, author, shots }`.
- **Card:** the picture, big, like an image card, with the site's name.
  Behance projects with many pictures become a carousel.

### 12. Code

- **From:** a note that is only one fenced code block (` ```js … ``` `), or a
  GitHub Gist link.
- **Card:** the code in JetBrains Mono (already a dependency), on a dark
  card, with its language in the corner. Long code fades out at the bottom.
- **Colors:** there's no code-highlight library yet. Add a small one
  (`highlight.js` core with a few languages, loaded only when a code card is
  open) or start with no colors.
- **Reader:** a "Copy" button. Edits stay as the same code block.
- **Where:** `parseCodeNote()` in `src/utils/markdown.js`, checked in
  `cardType()` before `textType()`.

### 13. Contact

- **From:** a note whose lines are a name and at least one phone or email,
  or a `.vcf` file kept alone in the note.
- **Card:** a calling card: the name, a round letter picture, then phone and
  email with small icons.
- **Reader:** tap to call (`tel:`), to write (`mailto:`), and "Save to
  phone", which makes a `.vcf` file in the browser.
- **Watch out:** keep the rule tight (short note, a real phone or email
  line), so ordinary notes don't turn into contacts by mistake. Tests should
  include notes that must *not* become contacts.

### 14. Table

- **From:** a note that is mostly a markdown table (most of its lines are
  table rows).
- **Card:** the first few rows and columns as a real table, the header in
  bold, the rest faded out.
- **Reader:** the full table, scrolling sideways on a phone.

### 15. Countdown

- **From:** a short note that is a name and a date: "Trip to Baguio — Dec 20",
  "Mom's birthday 2027-03-14". Read with the date helpers in `src/utils/dates.js`.
- **Card:** the number of days, big ("12 days"), the name under it. On the
  day: "Today". After: "3 days ago", faded.
- **Extra:** the thread redraws it once a day (the number changes with no
  edit). Later, it can use the reminders (`controllers/settings/reminders.js`)
  to ping on the day.

### New sites for old cards

- **GitLab:** `gitlab.com/owner/repo`. GitLab's API answers browsers like
  GitHub's. Add `fetchGitLab()` to `src/services/link-cards/repos.js` and a
  pattern in `links.js` next to `GH_RE` and `BB_RE`.
- **GitHub Gist:** `gist.github.com/user/id`. The Gist API gives the files.
  One file → a code card; many → a repo card listing them.
- **Hacker News:** `news.ycombinator.com/item?id=…`. The free Algolia HN API
  gives the post and its comment tree. Draw it with
  `src/views/cards/conversation-card.js`; add the new type to
  `isConversation()` in `src/models/note.js`.
- **Stack Overflow:** `stackoverflow.com/questions/…` (and other Stack
  Exchange sites). The Stack Exchange API gives the question and answers
  (CC BY-SA — credit it like Wikipedia). The accepted answer goes first.

## Order to build

Build in this order. Each step is small enough for its own pull request.

1. **Shared work** — the table of JSON-LD types, the address, price and date
   helpers. No new cards, but recipe and product must still work the same.
2. **Event**, **Real estate**, **Place** — the most use in a journal.
3. **Code**, **Table** — no network at all; quick.
4. **Podcast** — the player and CD look are already there.
5. **TV show** — a small change to film cards.
6. **App**, **Game**, **Course**, **Job post** — each is one more row in the
   JSON-LD table.
7. **Contact**, **Countdown** — need careful rules so normal notes aren't
   caught.
8. **GitLab**, **Gist**, **Hacker News**, **Stack Overflow**.
9. **Research paper**, **Design** — need new hosts allowed on the server.

## Things to keep true

- **Old notes don't change.** A card saved today keeps its type. New types
  only come from new links, or from a "Refresh card" the person asks for.
- **Works offline.** Every fact and photo the card shows is kept in the note,
  like the cards now. Listing photos and app screenshots are kept as files.
- **Your writing stays on your phone.** Note cards (code, contact, table,
  countdown) are read on the device only. Nothing from them is sent anywhere.
- **Free first.** Read the page's own JSON-LD before spending Firecrawl
  credits, as recipes and products do now.
- **Backups.** Each new detail object is in `DETAIL_KEYS`. An older version
  of the app reading a newer backup should show a new type as a plain
  webpage card, not an error. Check how `src/models/note-schema.js` handles
  a type it doesn't know (it falls back to the card's `kind`) before the
  first new type ships.
- **Search.** Each type has search words, and `npm test` covers each new
  reader with saved page data.
