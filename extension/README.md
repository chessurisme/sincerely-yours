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
   extension's **Details → Extension options** and put in your address.
4. Open Sincerely Yours in the same browser once, so it's ready to take posts.

## Use

Open a post, reel or carousel on instagram.com (or scroll one to the middle of
your feed) and click the extension's button, or press **Alt+Shift+S**. A tab
opens, downloads the post, and hands it to the app, which shows the new card.

The button shows a short sign when it can't save:

- **IG?**: the tab isn't instagram.com.
- **↻**: the tab was open before the extension was added. Reload it.
- **!**: no post found. Hover the button to see why.

## Good to know

- Go easy: save posts one at a time, like you would by hand. Many fast saves
  can make Instagram ask you to prove you're not a bot.
- Instagram changes its site often. If saving stops working, the extension
  may need a fix. When Instagram's data won't answer, it falls back to the
  pictures already on the page (only slides you've seen, no video).
- Without the app's service worker (the app never opened in this browser),
  the share goes through the app's server, which takes at most 4 MB.
