# Orbit, the helper

A little Saturn that answers questions about the cards a person picks. It uses Google's Gemini, by way of the app's own server.

## Where it is

- Off until the person turns it on in Settings > Orbit (`on` in the setting `orbit`, `models/orbit-on.js`). Off, its code isn't even loaded, and no card's menu has Ask Orbit. Its looks show on that page only once it is on.
- A round face (48px, its ring just inside the edge) floats at the bottom left of Home, Cards and Index pages only, and is hidden while the chat is open (`controllers/orbit/face.js: belongs`). It loads once the app is quiet (`src/main.js: orbitIfOn`), never with it.
- The music player's disc may sit on the same side: it stops above the face (`controllers/music-player.js: placeFab`). On a phone the whole bar starts above it too (`styles/components/music-player.css`).
- Ask Orbit, in a card's More menu, opens a new chat with that card. It sends `orbit:ask`, which `src/main.js` hears. Private and blocked cards don't have the row.

## Its look (Settings > Orbit)

- Looks, Color, Extra, and a color for the extra (`models/orbit.js`). Each extra remembers its own color. Saved as the setting `orbit`, which syncs.
- `views/orbit/mascot.js` draws it as plain SVG, each part for a pose: `turn` (the ball), `spin`, `roll` and `ry` (the ring). Eyes are plain black, and the ball stays at the middle of its ring. The ring is two halves, one behind the ball and one in front.
- To add a look, give `KINDS` a ball and a ring and add its name to `LOOKS`. To add an extra, add a drawing to `EXTRA` and a name with its first color to `EXTRAS`.

## How it moves (`views/orbit/alive.js`)

- One clock drives every Orbit on the page, so drawing one again never makes its ring jump. Moves (turn around, spin the ring, peek-a-boo) start and end at the resting pose, with full rounds only.
- Moods: waiting (eyes wander, blink), thinking, answering (happy, 6 seconds), resting (asleep with z's; it can't be poked, its ring still turns).
- While it thinks, its eyes follow the mouse, slowly (`look`). On a touch screen they wander by themselves. Sunglasses slide down its nose then, so the eyes show.
- It is drawn inside a shadow root (`roomIn`). Without it every frame made the browser check the whole app's styles again (`:has()` rules), which took most of a slow computer's time. Keep it there.
- Under 100px wide it is drawn 30 times a second. A part is changed only when it looks different, nothing is drawn off the screen, and with less motion asked for it stays still.

## The chat (`controllers/orbit/chat.js`, `views/orbit/chat.js`)

- A small window on a computer, where a click outside closes it; the whole screen on a phone. What was typed and picked is kept for each chat until the app closes.
- + shows the cards as they look (the Canvas's `views/canvas/card-wall.js`). Words or an ID find one, and an ID typed in the message brings its card along. At most 7 cards in a chat and 6 pictures at once (`models/orbit-words.js`).
- The newest 30 messages are drawn, then 30 more at a time (Show older messages). The cards drawn in the picker are let go when it closes, since they hold pictures.
- A tap on a card in the chat looks at it. Its checkboxes can be ticked, which changes the real card (`controllers/card-tick.js`, shared with Cards). Its links do nothing.
- A question is kept only together with its answer. One that got no answer, or none in 90 seconds, goes back in the box.
- Everything typed or answered is set as text, never HTML.
- Orbit asks a question back only to clear something up, and never ends with a suggestion, so no chat looks unfinished. That is a rule in its instructions (`api/_chat.js`).

## Chats and when one is done (`models/orbit-chats.js`)

- One subject, one chat. The newest chat is the one going on until three hours pass or another starts; every other is under Done. Nothing is stored for this, and writing in a done chat makes it the newest again.
- Orbit keeps short notes as the chat goes on. Each question takes along the notes, the last 6 messages and the chat's cards, not the whole chat.
- Saved as the setting `orbitChats`. Two devices' chats are put together instead of the newer copy winning (`mergeChats`, used by `models/synced-settings.js`). A deleted chat leaves a mark, so another device drops it too; Undo brings it back.
- Past 1.2 MB the person is asked to delete some, since a bigger setting would not sync.

## What goes to Google

- Only what was typed, the cards picked and the notes, never a private card or one blocked from the AI. A card made private later stays home from then on (`mayAsk`, asked again at each send).
- The person must be signed in with Google and past the age check (`services/ai-gate.js`).
- 30 messages a day for each person, counted on the server. Then Orbit rests until the count starts again (midnight UTC), kept on the device as `orbitRest`.
- Off in the EU area, the UK and Switzerland: Google allows only paid Gemini there. Once the key is a paid one, set `GEMINI_PAID` to `1` in Vercel.
- Each question shows in Sent to AI, with the names of its cards.

Files: `api/_chat.js`, `services/orbit.js`, `controllers/orbit/mood.js`, `controllers/settings/orbit.js`, `views/settings/orbit.js`, `styles/components/orbit-chat.css`, `styles/components/orbit-face.css`, `styles/pages/orbit.css`; tests `tests/orbit.test.js`, `tests/orbit-server.test.js`, `tests/e2e/orbit.spec.js`
