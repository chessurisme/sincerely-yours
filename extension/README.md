# Save from the Web

A small Chrome extension (it also works in Edge, Brave and Arc) that saves
what you're looking at into Sincerely Yours.

**On a social site**, it saves the post on screen as a post card, drawn like
a Substack Note's, with the site's own color along its top:

| Site      | Card type (search with `type:`) | Read from                         |
| --------- | ------------------------------- | --------------------------------- |
| Instagram | `instagram-post`, or `carousel` for multi-slide posts | Instagram's own web API |
| Facebook  | `facebook-post`                 | the page                          |
| Mastodon  | `mastodon-post`                 | the server's API (any server)     |
| Bluesky   | `bluesky-post`                  | Bluesky's public API              |
| X         | `x-post`                        | the page                          |
| Threads   | `threads-post`                  | the page and its link's preview   |
| LinkedIn  | `linkedin-post`                 | the page (its preview as a backup)|
| TikTok    | `tiktok-post`                   | TikTok's oEmbed                   |
| Tumblr    | `tumblr-post`                   | the page and its link's preview   |

The site's name works too: `type:instagram`, `type:twitter`, `type:bsky`.

The post's words, who posted it and its pictures come along. The pictures are
kept in the note (the sites' picture addresses stop working after a while).
Instagram carousels keep GIFs as GIFs and looping video slides as their
original MP4/WebM files, in slide order. Version 2.0.2 checks the bytes when
a CDN labels an image incorrectly. Reload the extension after updating its
files; previously saved JPEG posters need saving again to get their motion.
Saving an older post again updates its carousel media in place and keeps
your notes on it.
**A standalone video** is kept as its thumbnail with a play button: playing it opens
the post on its own site, so no video files are downloaded or stored.

**Anywhere else**, it saves the page's link. The app then reads the page
(with Firecrawl, or for free when it can't) and makes the card it should be:
an article, a recipe, a product, a YouTube video, a Reddit thread…

It reads the post the way the site's own page does, as you, in your browser.
Your login never leaves the page, and nothing goes to the app's server.

## Install

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this `extension` folder.
3. If your app isn't at `https://sincerely-yours-murex.vercel.app`, open the
   extension's **Details → Extension options** and put in your address. Also
   add it to `externally_connectable` (that's how the app tells the
   extension it's done) and to the content script's `exclude_matches` in
   `manifest.json`, then reload the extension.
4. Open Sincerely Yours in the same browser once, so it's ready to take what you save.

Chrome asks to let it "read and change all your data on all websites": it
needs that to show its pop-up on any page and to download a post's pictures.
It only reads a page when you press save.

## Use

Click the extension's toolbar button or press **Alt+Shift+S**. On a social
site, have the post open, or scroll it to the middle of the screen. On
instagram.com you can also put the pointer on a post's picture: a
**+ Save** button shows in its corner.

A pop-up in the bottom right says how it went: **Saving…**, then **Saved**
(or **Already saved**, when it was saved before; its card moves to the
top). **Open** shows the card in the app. You stay on the page: the app
does the saving in a tab of its own, which closes when it's done. If it
takes too long, that tab comes to the front so you can see why.

The toolbar button shows a short sign when it can't save:

- **—**: the tab isn't a web page (or it's the app itself).
- **↻**: the page wouldn't take the extension. Reload it.

## Good to know

- Go easy: save posts one at a time, like you would by hand. Many fast saves
  can make a site ask you to prove you're not a bot.
- Sites change often. If saving from one stops working, the extension may
  need a fix in `sites.js`. When Instagram's data won't answer, it falls
  back to the pictures already on the page.
- Facebook sometimes hides a post's link in the feed. Then open the post
  (click its time) and save it from there.
- Without the app's service worker (the app never opened in this browser),
  the share goes through the app's server, which takes at most 4 MB.
