# Search

The search box, the query language and suggestions. A search inside one Index is in index-pages.md.

## Matching and the query language

Matching and the query language (`type:`, `#tag`, `mood:`, `on:`, `is:`, `has:`, `from:`, `in:`, `color:`)

Files: `models/search.js`, `models/search-when.js`

## Skipping picture data

Skipping embedded picture data when building search text

Files: `utils/data-images.js`

## The box and its chips

- The box, its chips, history steps. Finer filters (`is:read`, `mood:nostalgic`, `has:comment`, `on:last-week`, `from:`, `in:`, `color:`…) become chips with an icon or a mood dot and plain words, like Same Space and private, once the search knows them (`models/search-filters.js: filterChip`, tested); the rest stay words.
- Chips are white with a thin line (dark in dark mode); only the `private` chip is the other way round (`styles/home/home.css`)

Files: `controllers/search.js`, `views/thread/search.js`, `models/search-filters.js`

## Suggestions

Suggestions under the box (rich chips: icon and word, never raw `type:article`)

Files: `controllers/search-suggestions.js`, `views/thread/search-suggest.js`

## Same Space in search

Same Space (cards near a card, on-device model)

Files: `models/space*.js`, `services/space/`, `views/thread/space.js`

## Utility commands

`controllers/search.js` opens utility commands without redrawing Cards underneath. A pending reset is drawn when returning home.
