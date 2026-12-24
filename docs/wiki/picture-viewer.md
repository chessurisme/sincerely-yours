# Picture viewer

A picture opened full size: its colors, caption and dropper.

## Picture viewer

- Picture viewer (a tap on a picture in an open card; on a computer in the room beside the side panel and under the tabs, like the reader). The picture grows out of the one tapped and rests between the top buttons and the foot, whose height is kept in `--foot-h` by a ResizeObserver; zoomed, it runs on under the glass.
- The room behind is tinted with its colors (`--tint-1` to `--tint-3`).
- The dropper is the app's own glass loupe, the same on every device (`controllers/color-picker.js`, `views/color-loupe.js`, `models/color-loupe.js`, tested; read on its first tap): a finger or the mouse moves it, arrows step it one square, the check or a mouse's click picks; the browser's dropper is only for a picture whose site won't share its pixels.
- Dots in the bar at the foot open the picture's colors (closed each time the viewer opens, so the picture shows whole and large first), 6 at most (`utils/palette.js: imageColors`; a picture from another site is asked for again in a copy it agrees to share, and with none readable the dots stay hidden): a tap copies one and says its name, Copy all, Save as card makes a palette card.
- Its CSS loads with the reader. Left open, it opens again with its tab (`viewerPlace`, `reopenViewer`). Under the picture is its caption, never its file name (`models/captions.js: realWords`, tested): one sentence a photojournalist would write, naming only what the picture shows (`api/summarize.js: CAPTION_RULES`), kept on the card as `captions` by picture (`captionKey`).
- It comes with the look a new picture gets (`pieces` says which of the pictures sent are one long one), or the first time an older picture is opened (`type: "caption"`), saved 1 ms newer so the card isn't "Edited" that day. A tap writes it over (`byHand`: the AI leaves it, an empty one too); with none, or on a private or locked card, the pill says "Add caption".
- A page's own caption or description shows before the AI's. The search and the reader's `alt` use it; it shows nowhere else

Files: `views/image-viewer.js`, `controllers/image-viewer.js`, `controllers/reader/viewer-colors.js`, `controllers/reader/caption.js`, `models/captions.js`, `styles/components/image-viewer.css`
