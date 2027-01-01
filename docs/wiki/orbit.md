# Orbit, the helper

A little Saturn that answers questions about a person's cards, finds them, and makes or changes them after a yes. Plain asks it answers by itself, on the device; the rest goes to Google's Gemini, by way of the app's own server.

## Where it is

- Off until the person turns it on in Settings > Orbit (`on` in the setting `orbit`, `models/orbit-on.js`). Off, its code isn't even loaded, and no card's menu has Ask Orbit. Its looks show on that page only once it is on.
- Its chat is a main tab (`#/chat`, icon `circle`) in Canvas's place, on a phone and in the side panel; while it is off, Canvas has that place. `views/side.js: markOrbit` puts `orbit-on` on `<html>` and its name on the tab, and keeps both in localStorage so the next start draws the right tabs at once. The page is `controllers/orbit/chat.js: openPage`, called by the router; the same panel moves between the page and the window.
- A round face (48px, no ring: `drawOrbit({ round })`) floats at the bottom left of Home, Cards and Index pages only, and is hidden while the chat is open (`controllers/orbit/face.js: belongs`). It loads once the app is quiet (`src/main.js: orbitIfOn`), never with it.
- The music player's disc may sit on the same side: it stops above the face (`controllers/music-player.js: placeFab`). On a phone the whole bar starts above it too (`styles/components/music-player.css`).
- Ask Orbit, in a card's More menu, opens a new chat with that card, and so does Ask Orbit on an open card, in Same Space's old place (`views/reader/extras.js: fillSpace`). It sends `orbit:ask`, which `src/main.js` hears. Private and blocked cards don't have the row.

## Its look (Settings > Orbit)

- A name (20 letters, used everywhere the app says Orbit, and told to the AI), a switch that hides the floating face, and one for notifications (`name`, `bubble`, `tell`).
- Looks, Color, Extra, and a color for the extra (`models/orbit.js`). Each extra remembers its own color. Saved as the setting `orbit`, which syncs.
- `views/orbit/mascot.js` draws it as plain SVG, each part for a pose: `turn` (the ball), `spin`, `roll` and `ry` (the ring). Eyes are plain black, and the ball stays at the middle of its ring. The ring is two halves, one behind the ball and one in front.
- To add a look, give `KINDS` a ball and a ring and add its name to `LOOKS`. To add an extra, add a drawing to `EXTRA` and a name with its first color to `EXTRAS`.

## How it moves (`views/orbit/alive.js`)

- One clock drives every Orbit on the page, so drawing one again never makes its ring jump. Moves (`TIME` and `POSE`: turn around, spin the ring, peek-a-boo, hop, hum, wink, nod, sneeze, dizzy, yawn) start and end at the resting pose, with full rounds only. To add one, give it a time and a pose; `wide`, `tall` and `tip` squash and lean it from its foot. The round face never spins its ring, since it has none.
- **It never sways from side to side** (Kyle hates it). Instead it hums: a small bob, and notes that float up (`mascot.js: humNotes`). It makes no sound.
- Moods: waiting (eyes wander, blink), thinking, answering (happy, 6 seconds), resting (asleep with z's; it can't be poked, its ring still turns).
- While it thinks, its eyes follow the mouse, slowly (`look`). On a touch screen they wander by themselves. Sunglasses slide down its nose then, so the eyes show.
- It is drawn inside a shadow root (`roomIn`). Without it every frame made the browser check the whole app's styles again (`:has()` rules), which took most of a slow computer's time. Keep it there.
- Under 100px wide it is drawn 30 times a second. A part is changed only when it looks different, nothing is drawn off the screen, and with less motion asked for it stays still.

## The chat (`controllers/orbit/chat.js`, `views/orbit/chat.js`)

- A small window on a computer, where a click outside closes it; the whole screen on a phone. What was typed and picked is kept for each chat until the app closes.
- Under every answer stand icons with no words (`pieces.js: actsEl`; each has a name for screen readers and as a tip): heart, reply, save as a note, new chat with this answer, ask the AI instead (only when the device answered), copy.
- **Hearts.** `hearted` on the message is when it was given, so it syncs with its chat. All chats has Hearts, a list of them, newest first; a tap goes to the answer in its chat, as far back as it is. Those of a chat in the Trash are left out.
- **Reply** puts the answer's words over the box (`about` in the draft), and they go along with the message, over which they stay. A new chat with an answer starts the same way. A reply always goes to the AI, which alone can read what it is about. Only the answer's words are sent (2,000 letters), never the cards it found.
- **Long pieces** (a list, quote or callout past 8 lines or 420 letters) have Show less, and the words of a new note begin short with Show more. Code is never cut. Judged by its words, not its size on the screen (`pieces.js: foldEl`). An opened list of cards has Show less too.
- Long code keeps its Copy button at the top of the chat while it is scrolled. That needs `overflow: clip` on the code, since `hidden` would hold it.
- **Full screen**, a button on a computer, for the window and the page alike. Escape makes it smaller first, and a click outside doesn't close it. From its page the panel moves to `body` meanwhile (`chat.js: setFull`).
- + shows the cards as they look (the Canvas's `views/canvas/card-wall.js`). Words or an ID find one, and an ID typed in the message brings its card along. At most 7 cards in a chat and 6 pictures at once (`models/orbit-words.js`).
- **Pictures, an article's too.** Most sites don't let a page read their pictures, so those come by way of the app's server (`link-cards/files.js: downloadFile`, used by `services/orbit.js: picturesOf`). Each card's first goes before any second, and one that can't be had leaves its place to the next. In the card's text, `[Picture 2: caption]` stands where the picture is, so Orbit knows which is which; one past the six is marked as not given.
- The picker stays open: a tap picks a card or takes it off, and Done goes back. While an answer is coming, three dots stand where it will be and Send is Stop (`AbortController`): the message goes back in the box, but Google may have read it and it counts. A message that got no answer has Try again.
- Under Orbit's name stands what the chat is about. Messages from other days have their day over them. A button goes to the newest message while it is out of sight, and the list of chats has a search from six chats on (`filterList`).
- The newest 30 messages are drawn, then 30 more at a time (Show older messages). The cards drawn in the picker are let go when it closes, since they hold pictures.
- A tap on a card in the chat, or on one it found, opens the card itself (`openCard`), with no preview in between. Closing it comes back to the chat where it was (`moved`); going anywhere else doesn't.
- A question is kept only together with its answer. One that got no answer, or none in 90 seconds, goes back in the box.
- Everything typed or answered is set as text, never HTML. An answer is light Markdown, read by `models/orbit-answer.js` and drawn by `views/orbit/pieces.js`: paragraphs, lists, code with a Copy button, callouts (`> [!tip]`), quotes, bold. A card's title is slanted, marked or not.
- A new answer comes in bit by bit (`views/orbit/arrive.js`, its pace in `models/orbit-pace.js`): ten words a second, each a little sooner than the last, up to forty. Code, a callout or a box shows a skeleton of its own size for 3 to 5 seconds first; boxes wait for the last word. It is all on the page from the start, only hidden, so nothing moves. A tap on the answer shows the rest at once, and so does anything that draws the chat again. With less motion asked for it is just there.
- When it has to ask something it may give short answers to tap (`replies`), shown under the last message only.
- An answer that comes while nobody looks leaves a red dot on the face, the tab and its chat in the list, until it is opened (`mood.js: setUnread`, the device's own setting `orbitUnread`). The installed app's icon gets a badge. With the switch on, a notification too, only while the app is not in front (`services/reminders.js: notify`).
- Orbit asks a question back only to clear something up, and never ends with a suggestion, so no chat looks unfinished. That is a rule in its instructions (`api/_chat.js`).

## What it can do (`models/orbit-offers.js`, `controllers/orbit/offers.js`)

- The AI lists `actions`: find cards, cards close to one (Same Space), lost cards, an Index from a search (`gather`), a new note, add to a note, rename, tag, put in an Index, pin, bring back on a day, write the summary again, delete. They become offers, kept on its message.
- **Every change waits for a tap on its button.** Words inside a saved page could talk the AI into asking for one, so nothing it says changes a card by itself. Only looking (`find`, `near`, `lost`, and the search of a `gather`) runs at once, since it only reads, on the device; what it finds is not sent anywhere until the person adds it.
- Changes can be undone (a toast), and deleting goes to the Trash. Private and blocked cards are never found or changed, and it can't add a private tag.
- What a search finds has the best match first (`models/search.js: bestFirst`): the whole title, part of it, a tag, a word of the text, part of a word, and the newest first among equals. Add cards sorts the same way once something is typed.
- Found cards are a list to tick: five rows, then Show more, at most 21. A chat holds 7, so the button says "Add all 4", "Add first 7" or "Add 2 cards", and the boxes stop when it is full. See in Cards opens the same search.
- **An Index from a chat** ("put my tea cards together"). `gather` searches every card here, up to 100, and lists them all ticked; the person takes off what doesn't belong, then makes the Index. One with that name already gets the cards added. `index` is only for cards already in the chat. Undo takes the new Index away again, unless it was changed since.
- **Bring back on a day.** The box has Other day, which opens the app's own calendar. A box left until its day went by only offers a new day.
- To add one: a kind in `KINDS`, a box in `pieces.js: ACT`, what it does in `offers.js: DO`, and a line in the AI's instructions (`api/_chat.js`).

## What it answers by itself (`models/orbit-ask.js`, `models/orbit-alone.js`)

Every message is read on the device first. One the app can answer with what it has asks no AI: nothing is sent, no message is used up, and it works offline, signed out and while Orbit rests.

- **What it knows:** find and count cards (by words, tag, kind, day), lost cards, cards close to one, an Index from a search, and with a card in the chat: pin, tag, rename, put in an Index, bring back, delete, add words, its summary, the boxes left to tick, the words in its picture. "New note: …" saves those words as typed. Also hello, thanks and "what can you do".
- **It only takes what it is sure of.** `readAsk` matches whole sentences, and a word that asks for thinking ("best", "compare", "something shorter") gives null, which is the AI's. So does "this" when the chat has more than one card it could mean, and a message after a question of the AI's.
- **Found nothing, or only by forgiving the spelling** (`sure: false`): the AI is asked, since it may know other words. When it can't be asked, what was found here is shown.
- A summary and a picture's words are what the AI wrote on the card before. A card that has none goes to the AI.
- The same boxes and the same rule as the AI's: every change waits for its button, and private and blocked cards are never found.
- Its answers have the Ask the AI instead icon (`alone` on the message), which sends the same question on (`chat.js: askAgain`).
- While it rests the box still sends; what takes the AI goes back in the box with the time it wakes.
- To teach it an ask: a sentence in `readAsk`, its answer in `answerAlone`, and in `tests/orbit-alone.test.js` both what it takes and a close one it must not.

## What it does without a message (`models/orbit-homes.js`, `models/orbit-week.js`)

These run on the device: nothing is sent, no message is used up, and they work while Orbit rests.

- **Find lost cards**, a button in a new chat while there are any. Here "lost" means in no Index (`is:unlisted`), which is wider than the search's `is:lost`; private cards, blocked ones and notes on a card are left out. At most 21 in a list, the ones with a home first, then the newest. An Index fits a card when it is about one of its tags, when half of its cards (two at least) share a tag with it, or when two or more of its closest cards are in it. Other and Pick an Index open the app's own sheet. Whether a card still needs a home is read from the Indexes each time, never stored. The AI can ask for the same list (`lost`).
- **The weekly look back**, over a new chat: how many cards were saved in seven days, the tag most used on them, the older card (30 days or more) closest to a new one and why, and how many sit in no Index. It shows for a day from when it is first seen, or until Skip, then not for a week (`orbitWeek`, which syncs, so one device is enough). Never for a week with nothing saved.
- **Save as a note**, under every answer. What is in its boxes goes along, with links to the cards it found. The note is named by the question (the chat's name when that was a word or two) and ends with links to the cards the chat had by then. The answer remembers its note (`kept`); once that note is deleted the button is back.

## Chats and when one is done (`models/orbit-chats.js`)

- One subject, one chat. The newest chat is the one going on until three hours pass or another starts; every other is under Done. Nothing is stored for this, and writing in a done chat makes it the newest again.
- Orbit keeps short notes as the chat goes on. Each question takes along the notes, the last 6 messages and the chat's cards, not the whole chat.
- The list of chats, the hearts and the Trash have each row in its own glass box, like a card in an Index's list. With nothing in them they show a drop of glass and two lines, like the app's own Trash page (`views/orbit/chat.js: emptyEl`).
- Saved as the setting `orbitChats`. Two devices' chats are put together instead of the newer copy winning (`mergeChats`, used by `models/synced-settings.js`). Messages stand by their time, and two of the same moment keep the order they were written in: a question and the answer found on the device often share one. A deleted chat waits 30 days in the chats' own Trash (`trashedAt`), where it can be restored or deleted for good. Then it leaves a mark, so another device drops it too.
- Past 1.2 MB the person is asked to delete some, since a bigger setting would not sync.

## What goes to Google

- Nothing for what it answers by itself, though those messages go along with the next question like any other.
- Only what was typed, the cards picked and the notes, never a private card or one blocked from the AI. A card made private later stays home from then on (`mayAsk`, asked again at each send).
- The person must be signed in with Google and past the age check (`services/ai-gate.js`).
- 100 messages every two hours for each person, counted on the server by the clock (from midnight UTC, so on even hours in the Philippines). Then Orbit rests until the count starts again, kept on the device as `orbitRest`.
- Everyone together has 350 a day (`api/_per-caller.js: CHAT_POOL_SHARE`), counted in Google's day, which starts at midnight Pacific time (4 PM in the Philippines, 3 PM in summer time). Google's free limit for the model Orbit uses, Flash-Lite, is 500 a day and 15 a minute for the whole app, and the summaries use it too (up to 143 in a day by Jan 2027), so 150 stay free for them. The numbers are in Google AI Studio, and only there. Once everyone's are used up, Orbit rests until that day ends.
- One message is one request. When Flash-Lite is busy or down, or its answer can't be read, the same message is tried once more on Flash, which has only 20 a day (`api/_ai.js`).
- Off in the EU area, the UK and Switzerland: Google allows only paid Gemini there. Once the key is a paid one, set `GEMINI_PAID` to `1` in Vercel.
- Each question shows in Sent to AI, with the names of its cards.

Files: `models/orbit.js`, `models/orbit-on.js`, `models/orbit-ask.js`, `models/orbit-alone.js`, `models/orbit-homes.js`, `models/orbit-week.js`, `models/orbit-pace.js`, `api/_chat.js`, `services/orbit.js`, `controllers/orbit/mood.js`, `controllers/settings/orbit.js`, `views/settings/orbit.js`, `styles/components/orbit-chat.css`, `styles/components/orbit-pieces.css`, `styles/components/orbit-face.css`, `styles/pages/orbit.css`; tests `tests/orbit.test.js`, `tests/orbit-server.test.js`, `tests/orbit-answer.test.js`, `tests/orbit-alone.test.js`, `tests/e2e/orbit.spec.js`
