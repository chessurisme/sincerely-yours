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
- Enter turns the plain words in the box into chips too, one for each word (`models/search-filters.js: splitWords`, tested). A phrase in quotes and "last week" are one chip; `-apple` reads "Not apple". What asks for nothing yet (`type:aud`) stays in the box to fix. The search finds the same cards as before Enter, so they aren't drawn again.
- A search from the pop-up or the recent ones is finished, so its words are chips (`showSearch` with `words`). Words from Quick Note or an Index's Search all cards stay in the box to edit. The history step remembers which it was.
- Chips are white with a thin line (dark in dark mode); only the `private` chip is the other way round (`styles/home/home.css`)

Files: `controllers/search.js`, `views/thread/search.js`, `models/search-filters.js`

## The question mark (the search guide)

- The question mark sits before the x and is always there. It opens a sheet with one line for each way to search and its examples as chips (`views/thread/search-guide.js`, with its CSS, loaded on the first tap). A whole example (a kind, "yesterday", No nested cards) is searched at once; the others go in the box with the part to change selected (`search.js: tryExample`).
- "No nested cards" is `is:main`: a chip like any other, for that search only. `is:nested` finds only the nested ones.
- On a phone, New Card steps aside while there is something in the search, and the lens while there are chips: the chips and the next word need the room.

Files: `controllers/search-guide.js`, `views/thread/search-guide.js`, `styles/components/search-guide.css`

## Suggestions

Suggestions under the box (rich chips: icon and word, never raw `type:article`)

Files: `controllers/search-suggestions.js`, `views/thread/search-suggest.js`

## Same Space in search

Same Space (cards near a card, on-device model)

Files: `models/space*.js`, `services/space/`, `views/thread/space.js`

## Utility commands

`controllers/search.js` opens utility commands without redrawing Cards underneath. A pending reset is drawn when returning home.

## The words a search knows (`models/search.js: parseQuery`)

The search, read once. "type:audio" asks for a kind of card ("type:document" for PDFs, see typeNamed); "#word" asks for a tag, and a tag with spaces is searched with dashes ("#rainy-days"). Every other word is looked for on its own in the text, tags and summary, so "pie apple" finds "apple pie". A "type:" still being typed ("type:aud") asks for nothing yet; nor does a lone "#". "has:comment" (or highlight, note, bookmark, file, link, pin, done) asks for cards that have one. "mood:blue" (or yellow, green, red) asks for cards whose top emotions are in that color; "mood:nostalgic" for cards that feel that way, with dashes for spaces ("mood:burned-out"). A word on its own finds an emotion too.

And the finer parts (`models/search-when.js` has the dates and colors):

~~~text
on:2026-11  on:last-week  before:2026  after:yesterday  since:3m
  when it was saved; "last week" or "yesterday" written plainly work too
color:red  color:#cc5500   a palette (or a color in a note) of that color
from:nytimes  (or site:)   where a link is from
by:author                  who wrote it
in:index-name              cards in that Index, its sections too
is:done  is:unread  is:pinned  is:link  is:mine  is:untagged  is:unlisted (in no Index)
is:private                 cards tagged private, nsfw or hidden (models/private-cards.js);
                           they show in no other search unless it names one of those words
title:word                 only in the title
is:main  is:nested         cards that sit on no other card, or only those that do
is:lost                    cards nothing leads to (wiki: same-space)
format:pdf                 a kind of file on the card, its pictures' too
text:car                   only in the note's text, or the words read in its pictures
object:car                 what its pictures show: their captions, the summary and the tags
tag:trip                   the same as #trip
cats || dogs               either word; plain words and phrases only
"two words"                the words together, in that order
-word                      cards without it
~~~

## Dates and colors (`models/search-when.js`)

The finer parts of a search (`models/search.js`): when a card was saved, and what color it is. No DOM and no app state, so it can be tested on its own.

Dates

~~~text
on:2026-11-10   on:2026-11   on:2026      one day, month or year
on:today        on:yesterday              (also date:, saved:, when:)
on:this-week    on:last-month  on:last-year
on:november     on:nov-2025               a month of any year, or of one
on:may-19th     on:may-19-2026            a day of any year, or of one
on:7d  on:2w  on:3m  on:1y                the last 7 days, 2 weeks…
before:2026-06  after:last-month  since:2025
~~~

Written plainly ("last week", "yesterday", "May 19th") they work too, and then the words are also looked for in the cards, in case they were meant as words.

Colors

~~~text
color:red  color:teal  color:#cc5500      a palette (or a color written
in a note) close to that color.
~~~
