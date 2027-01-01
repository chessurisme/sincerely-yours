// What each ⓘ in Settings explains (controllers/help.js shows it in a sheet).
// Written plainly: a one-line answer first, then how it works in short
// points, then one tip. A `points` or `tip` can be left out.
//
// To add one: an entry here, and a button beside the setting in index.html:
//   <button class="info-btn" type="button" data-info="key" aria-label="About …">…</button>
import { SPACE_IMAGE_MB, SPACE_MIN_CARDS, SPACE_TEXT_MB } from "./constants.js";

const isApple = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const HELP = {
	// ---- Recovery ----
	restart: {
		title: "Restart the app",
		lead: "Closes the app and opens it again, like turning it off and on.",
		points: ["What you wrote is saved first.", "Use it first when something looks stuck."],
	},
	"sync-now": {
		title: "Sync now",
		lead: "Checks Google Drive for changes and sends yours up right away, instead of waiting.",
		points: ["The word beside it says how syncing is going now. Security & Data shows the same status.", "It needs the internet, and Google Drive backup turned on."],
	},
	"download-drive": {
		title: "Download what's on Google Drive",
		lead: "Saves a ZIP file of every card, picture and file in your Google Drive backup.",
		points: [
			"It only reads Drive, so it's safe even if this device looks wrong.",
			"If this device has changes that haven't synced, they won't be in it.",
			"To save what this device has, use Download what's on this device in Security & Data.",
		],
		tip: "Still stuck? Download this first, so you have a copy, then try the rest.",
	},
	trash: {
		title: "Trash",
		lead: "Cards you deleted stay here for 30 days.",
		points: ["Open it to bring one back.", "After 30 days they go for good."],
	},
	"upload-volumes": {
		title: "Upload every volume again",
		lead: "Sends all your cards to Google Drive again, in fresh files.",
		points: ["A volume is one file that holds a group of your cards.", "Use it if another device is missing cards that this one has.", "It syncs first, so nothing from your other devices is missed."],
	},
	relayout: {
		title: "Lay the cards out again",
		lead: "Draws the Cards page again from the start.",
		points: ["Use it if cards overlap or leave odd gaps.", "Your cards themselves don't change."],
	},

	// ---- Notifications ----
	reminder: () => ({
		title: "Daily reminder",
		lead: "A gentle nudge to write, at the times you choose.",
		points: [
			"Tap Add Reminder to pick a time. You can have more than one.",
			"Reminders only work once the app is on your home screen.",
			isApple() ? "On iPhone and iPad, a reminder only comes if the app was open a little while ago. Apple doesn't let a closed web app wake up." : "",
		],
		tip: "Pick a calm time of day, like after dinner or before bed.",
	}),

	// ---- Display ----
	dates: {
		title: "Show dates",
		lead: "Sorts your cards by the day you made them.",
		points: ["On: each day gets its own heading, like “Monday, Nov 3”.", "Off: all your cards sit together in one grid, newest first."],
	},
	columns: {
		title: "Columns on a computer",
		lead: "Sets the maximum columns for Cards.",
		points: ["The layout uses fewer columns when the sidebar, a split pane, or a smaller screen leaves less room."],
	},
	phoneColumns: {
		title: "Phone columns",
		lead: "How many cards sit side by side on a small screen.",
		points: ["It works on Cards, and in an Index set to Masonry.", "1: big cards, easy to read.", "2: smaller cards, so you see more at once."],
	},
	nested: {
		title: "Open nested cards in",
		lead: "Where a card opens when you tap it from the card it sits on, or from one of its notes.",
		points: ["Split: it opens beside the card you are reading, so you see both.", "New tab: it opens in a new tab next to this one."],
	},
	wrap: {
		title: "Wrap tables and code",
		lead: "What happens to very long lines in tables and code.",
		points: ["On: long lines fold onto the next line, so everything fits on screen.", "Off: lines stay whole, and you scroll sideways to read them."],
		tip: "Press Alt+Z anywhere in the app to switch it quickly.",
	},

	// ---- AI ----
	"space-model": {
		title: "Same Space model",
		lead: "A small AI that lets Same Space find cards that feel alike.",
		points: [
			"It runs on your device, so your notes never leave it.",
			`Words: all-MiniLM-L6-v2 (${SPACE_TEXT_MB} MB). Pictures: MobileCLIP S0 by Apple (${SPACE_IMAGE_MB} MB). The picture one only comes once you have picture cards.`,
			"It downloads once from Hugging Face. After that, it works with no internet.",
			`Same Space opens once you have ${SPACE_MIN_CARDS} cards.`,
		],
		tip: "Download it while you're on Wi-Fi.",
	},
	whisper: {
		title: "Whisper",
		lead: "A small AI that writes down the talking in audio and video files you upload.",
		points: [
			"It runs on your device. The file never leaves it.",
			"When you tap Send to AI on a card with a recording, Gemini gets the words, and a few small pictures from a video. Then it writes the summary.",
			"It works for files up to 30 minutes. It knows many languages, but it can mishear words.",
			"It downloads once from Hugging Face. Delete it any time: your cards and summaries stay.",
		],
		tip: "Download it while you're on Wi-Fi.",
	},
	wifi: {
		title: "Download on Wi-Fi only",
		lead: "Waits for Wi-Fi before downloading the model, so it doesn't use your mobile data.",
		points: ["Some browsers can't tell Wi-Fi from mobile data. Then the app asks you once."],
	},
	"lost-star": {
		title: "Lost star on home",
		lead: "Once a day, an old card you may have forgotten shows up at the top of home.",
		points: ["It's a card from 3 months ago or more that's close to what you saved today.", "It stays the same all day.", "Tap × to hide it until tomorrow."],
		tip: "It needs the Same Space model, and something saved in the last 3 days.",
	},
	nebulas: {
		title: "Nebulas",
		lead: "Groups of cards that feel alike but aren't in an Index yet.",
		points: [
			"Each one has 5 to 12 cards, and every card is close to at least half of the others.",
			"Its name comes from what most of its cards share: a tag, a feeling or a word.",
			"Open one to check its cards, leave out any that don't fit, and make an Index.",
		],
		tip: "No nebulas yet? Save more cards, or wait until they're all placed.",
	},
	"lost-cards": {
		title: "Lost cards",
		lead: "Cards that nothing else leads to.",
		points: ["No other card is like them, and they're in no Index.", "They aren't linked or pinned, and have no notes on them.", "Link one, add it to an Index, or let it go."],
		tip: "You can also search for is:lost.",
	},
	rebuild: {
		title: "Rebuild Same Space",
		lead: "Works out every card's close cards again, from the start.",
		points: ["Use it if Same Space seems off.", "It runs in the background while the app is open. Your cards aren't changed."],
	},
	"delete-model": {
		title: "Delete Same Space model",
		lead: "Frees the space the Same Space model takes on this device.",
		points: ["Same Space stops until you download the model again.", "Your cards, Indexes and backup aren't touched."],
	},
	feelings: {
		title: "Feelings for every card",
		lead: "Finds the top feelings of every card, your own notes too.",
		points: ["Each card's words go to Google's Gemini, 20 cards at a time.", "Every batch shows up in Sent to AI.", "Comments and highlights never go."],
		tip: "Then search for mood:blue, or a feeling like nostalgic.",
	},
	"sent-to-ai": {
		title: "Sent to AI",
		lead: "A list of everything this app sent to an AI outside your device.",
		points: [
			"Right now that's Google's Gemini. It writes summaries, tags and feelings for links and pictures.",
			"A recording or video is never sent itself: your device writes down what is said, and only the words and a few small pictures from a video go.",
			"Notes you write are sent only when you tap Send to AI or add them to a chat with Orbit. A picture in one goes without your words.",
			"Tap an entry to see exactly what went and what came back.",
			"Same Space isn't in the list, because it never sends anything.",
		],
		tip: "The list stays on this device. It isn't in your backup.",
	},

	// ---- Security & Data ----
	biometric: {
		title: "Biometric credentials",
		lead: "Asks for your face or fingerprint before the app opens.",
		points: ["It locks the screen only. The notes saved in this browser aren't scrambled."],
		tip: "To keep your Google Drive backup private too, turn on Lock backup with a password.",
	},
	"shared-links": {
		title: "Shared by you",
		lead: "A link to one card that anyone can open for 24 hours.",
		points: [
			"A note you wrote shows its title, its words and one picture. Anyone with the link can read it.",
			"A card with a link shows only the title, the picture and the link. Your own notes on it never go.",
			"Comments, tags and Indexes never go with any card.",
			"You can share up to 10 cards at a time. A slot frees up when a link ends or you stop it.",
			"Articles open on the author's own site. We don't copy them.",
		],
		tip: "A note can be shared up to 100,000 characters long. To share fewer things, stop a link in this list.",
	},
	drive: {
		title: "Google Drive backup",
		lead: "Keeps a copy of your notes in your own Google Drive.",
		points: [
			"It goes in a hidden folder only this app can open, so it won't clutter your Drive.",
			"Sign in on another device and your notes show up there too.",
			"Turn it off any time. Your notes stay on this device.",
		],
	},
	"backup-lock": {
		title: "Lock backup with a password",
		lead: "Scrambles your notes with a password before they go to Google Drive.",
		points: ["Only someone with the password can read the backup, not even Google.", "Your other devices ask for the password once.", "Files added before you turned the lock on stay as they were."],
		tip: "If you forget the password, the backup can't be opened. Keep it somewhere safe.",
		warn: true,
	},
	"delete-backup": {
		title: "Delete Google Drive backup",
		lead: "Removes this app's backup from your Google Drive for good.",
		points: ["The cards on this device stay.", "Google Drive backup turns off. Turn it on again to make a new backup."],
		tip: "Download what's on this device first, so you still have a copy.",
		warn: true,
	},
	"delete-cards": {
		title: "Delete All Cards",
		lead: "Moves every card to the Trash, on all your devices.",
		points: ["You type a few words first, so it can't happen by mistake.", "A copy is saved to your Downloads first.", "Cards stay in the Trash for 30 days. You can bring them back until then."],
		warn: true,
	},
	"download-device": {
		title: "Download what's on this device",
		lead: "Saves a ZIP file of every card, picture and file on this device.",
		points: [
			"It works without the internet, and without Google Drive backup.",
			"If another device has changes that haven't synced here, they won't be in it.",
			"To save what Google Drive has, use Download what's on Google Drive in Recovery.",
		],
		tip: "Import data can read this file later.",
	},
	import: {
		title: "Import data",
		lead: "Brings cards in from a ZIP or JSON file this app saved.",
		points: ["Your other cards stay. Importing doesn't erase them.", "It also takes an Index someone shared with you as a file."],
	},

	// ---- Usage ----
	firecrawl: {
		title: "Firecrawl credits",
		lead: "Firecrawl reads web pages so your link cards get a picture, a title and a summary.",
		points: [
			"Each card uses about 5 credits. Credits renew every month.",
			"This device can make up to 20 Firecrawl cards a day.",
			"The server also keeps each person to 25 Firecrawl cards and 150 summaries a day, so it stays fair.",
			"Links saved before this feature never use it.",
		],
		tip: "Running low? New cards use free sources instead, so saving links still works.",
	},
	summaries: (daily) => ({
		title: "Gemini summaries",
		lead: "Gemini writes a one-sentence summary, a list of key points and tags for each new link and picture, and a plot for books and films.",
		points: [`This device can make up to ${daily} summaries a day.`, "It also picks the card's top feelings, for search.", "If Gemini can't help, the card keeps its full description."],
		tip: "Everything sent shows in Settings > AI > Sent to AI.",
	}),
	marker: (freeDollars, perThousand) => ({
		title: "Marker PDF reading",
		lead: "Marker turns a PDF into text you can read and search, even scanned pages.",
		points: ["Use “Read as text” on a PDF to start.", `It costs $${perThousand} for 1,000 pages, and the first $${freeDollars} each month is free.`],
		tip: "A PDF you've read before opens again for free.",
	}),
	"drive-storage": {
		title: "Google Drive storage",
		lead: "How much of your Google Drive this app's backup takes, next to your other files.",
		points: ["The backup is small: mostly text, plus the files you add to notes."],
	},
};
