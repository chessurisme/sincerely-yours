# Save from Instagram

A small Chrome extension (it also works in Edge, Brave and Arc) that saves the
Instagram post you're looking at into Sincerely Yours:

- a **carousel** becomes a carousel card (a video slide is kept as its cover picture),
- a **reel** becomes a video card,
- a **post** becomes a picture card.

The caption and the link come along. It reads the post the way Instagram's
own page does, as you, in your browser. Your login never leaves the page,
and nothing goes to the app's server.

## Install

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this `extension` folder.
3. If your app isn't at `https://sincerely-yours-murex.vercel.app`, open the
   extension's **Details → Extension options** and put in your address. Also
   add it to `externally_connectable` in `manifest.json` (that's how the app
   tells the extension it's done), then reload the extension.
4. Open Sincerely Yours in the same browser once, so it's ready to take posts.

## Use

On instagram.com, put the pointer on a post's picture: a **+ Save** button
shows in its corner. Click it. Or, with a post open (or scrolled to the
middle of your feed), click the extension's toolbar button or press
**Alt+Shift+S**.

A pop-up in the bottom right says how it went: **Saving…**, then **Saved**
(or **Already saved**, when the post was saved before; its card moves to the
top). **Open** shows the card in the app. You stay on Instagram: the app
does the saving in a tab of its own, which closes when it's done. If it
takes too long, that tab comes to the front so you can see why.

The toolbar button shows a short sign when it can't save:

- **IG?**: the tab isn't instagram.com.
- **↻**: the tab was open before the extension was added. Reload it.

## Good to know

- Go easy: save posts one at a time, like you would by hand. Many fast saves
  can make Instagram ask you to prove you're not a bot.
- Instagram changes its site often. If saving stops working, the extension
  may need a fix. When Instagram's data won't answer, it falls back to the
  pictures already on the page (only slides you've seen, no video).
- Without the app's service worker (the app never opened in this browser),
  the share goes through the app's server, which takes at most 4 MB.
