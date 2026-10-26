// The callout's icon picker: every Lucide icon (with the lab's beta icons)
// or an emoji, searchable. One popover on <body>, placed under the icon that
// opened it; picking calls back and closes it.
import { iconSVGNow, loadIconSet } from "../icons/lucide-set.js";

// Common emoji with words to find them by. Any other emoji can be typed or
// pasted into the search box.
const EMOJI = `💡 idea light bulb|✏️ pencil write|📝 memo note|📌 pin|⭐ star|✨ sparkles magic|🔥 fire hot|❤️ heart love|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|✅ check done|❌ cross no|⚠️ warning caution|❗ exclamation important|❓ question|ℹ️ info|🚫 forbidden stop|🔒 lock private|🔑 key|🗝️ old key|📣 announce|🔔 bell reminder|⏰ alarm clock|⏳ hourglass time|📅 calendar date|🗓️ spiral calendar|📖 book read|📚 books|🔖 bookmark|📎 paperclip|✂️ scissors|🖊️ pen|🖋️ fountain pen|📒 ledger|📓 notebook|📔 journal|🗒️ notepad|📋 clipboard|📂 folder|🗂️ dividers|🏷️ label tag|💬 speech talk|💭 thought bubble|🗨️ speech left|👀 eyes look|👋 wave hello|👍 thumbs up yes|👎 thumbs down|👏 clap|🙏 pray thanks please|🤝 handshake|💪 strong|🧠 brain think|🎯 target goal|🏆 trophy win|🥇 gold medal|🎉 party celebrate|🎁 gift present|🎈 balloon|🎂 cake birthday|☕ coffee|🍵 tea|🍎 apple|🍋 lemon|🍓 strawberry|🍞 bread|🍕 pizza|🍜 noodles|🍰 cake slice|🌱 seedling grow|🌿 herb leaf|🍀 clover luck|🌸 blossom flower|🌻 sunflower|🌷 tulip|🌹 rose|🍂 autumn leaves|🌈 rainbow|☀️ sun|🌙 moon night|⭐️ star|☁️ cloud|🌧️ rain|❄️ snow cold|⚡ lightning bolt|🌊 wave sea|🌍 earth world|🏠 home house|🏡 garden house|🏢 office|🏫 school|✈️ plane travel|🚗 car|🚲 bike|🚀 rocket launch|🗺️ map|🧭 compass|⛰️ mountain|🏖️ beach|🎵 music note|🎶 music|🎧 headphones|🎸 guitar|🎹 piano|🎨 art palette paint|🖌️ paintbrush|📷 camera photo|🎬 film movie|📺 tv|🎮 game|🧩 puzzle|♟️ chess|🎲 dice|💻 laptop computer|⌨️ keyboard|🖥️ desktop|📱 phone|🔋 battery|🔌 plug|💾 save disk|🛠️ tools|🔧 wrench|🔨 hammer|⚙️ gear settings|🧪 test tube|🔬 microscope|🔭 telescope|🧬 dna|💊 pill|🩺 stethoscope health|💰 money bag|💵 dollar|💳 card|🧾 receipt|📈 chart up|📉 chart down|📊 bar chart|🛒 cart shop|🎓 graduate|✍️ writing hand|🕯️ candle|🪴 plant|🧸 teddy bear|🐶 dog|🐱 cat|🦊 fox|🐻 bear|🐼 panda|🐸 frog|🦋 butterfly|🐝 bee|🐢 turtle|🐙 octopus|🦉 owl|🐦 bird|🌵 cactus|😀 smile happy|😊 blush|😂 laugh|🥲 tear smile|😍 heart eyes|🤔 thinking|😴 sleep|😢 cry sad|😡 angry|😮 wow|🥳 party face|😎 cool|🤓 nerd|🙃 upside down|😌 relieved|🫶 heart hands|🤞 fingers crossed|👉 point right|☝️ point up|🔗 link|🧷 safety pin|🪄 wand|🔮 crystal ball|🧿 nazar|♻️ recycle|➕ plus|➖ minus|➡️ right arrow|⬆️ up arrow|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle`
	.split("|")
	.map((row) => {
		const [emoji, ...words] = row.split(" ");
		return { emoji, words: words.join(" ") };
	});

const MAX_ICONS = 240;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

let picker = null;

function build() {
	const root = document.createElement("div");
	root.className = "icon-picker";
	root.hidden = true;
	root.setAttribute("role", "dialog");
	root.setAttribute("aria-label", "Choose an icon");
	root.innerHTML = `
		<div class="icon-picker__head">
			<input class="icon-picker__search" type="search" placeholder="Search icons or type an emoji" aria-label="Search icons" autocomplete="off" />
			<div class="icon-picker__tabs" role="tablist">
				<button type="button" role="tab" class="icon-picker__tab" data-tab="icons" aria-selected="true">Icons</button>
				<button type="button" role="tab" class="icon-picker__tab" data-tab="emoji" aria-selected="false">Emoji</button>
			</div>
		</div>
		<div class="icon-picker__grid" role="listbox"></div>
		<p class="icon-picker__note"></p>`;
	document.body.append(root);
	return root;
}

function close() {
	if (!picker) return;
	picker.root.hidden = true;
	document.removeEventListener("pointerdown", picker.outside, true);
	document.removeEventListener("keydown", picker.keys, true);
	const done = picker.onClose;
	picker.onClose = null;
	if (done) done();
}

function render() {
	const { root, tab, current } = picker;
	const grid = root.querySelector(".icon-picker__grid");
	const note = root.querySelector(".icon-picker__note");
	const query = root.querySelector(".icon-picker__search").value.trim().toLowerCase();
	root.querySelectorAll(".icon-picker__tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
	grid.replaceChildren();
	grid.classList.toggle("is-emoji", tab === "emoji");
	const cell = (value, inner, label) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "icon-picker__cell";
		b.setAttribute("role", "option");
		b.setAttribute("aria-selected", String(value === current));
		b.title = label;
		b.setAttribute("aria-label", label);
		b.innerHTML = inner;
		b.addEventListener("click", () => {
			const pick = picker.onPick;
			close();
			pick(value);
		});
		grid.append(b);
	};
	// Something typed that is an emoji: offer it as is.
	const typed = root.querySelector(".icon-picker__search").value.trim();
	if (typed && EMOJI_RE.test(typed) && [...typed].length <= 4) cell(typed, typed, `Use ${typed}`);
	if (tab === "emoji") {
		const list = query ? EMOJI.filter((e) => e.words.includes(query)) : EMOJI;
		for (const e of list) cell(e.emoji, e.emoji, e.words.split(" ")[0]);
		note.textContent = list.length ? "" : "No emoji by that name. Type or paste one above.";
		return;
	}
	const names = picker.names;
	if (!names) {
		note.textContent = "Loading icons…";
		return;
	}
	const words = query.split(/[\s-]+/).filter(Boolean);
	const found = words.length ? names.filter((n) => words.every((w) => n.includes(w))) : names;
	for (const name of found.slice(0, MAX_ICONS)) cell(name, iconSVGNow(name), name.replace(/-/g, " "));
	note.textContent = !found.length
		? "No icon by that name."
		: found.length > MAX_ICONS
			? `${found.length - MAX_ICONS} more. Search to narrow them down.`
			: "";
}

/**
 * Opens the picker under `anchor` (an element). `current` is the icon in use;
 * `onPick(icon)` gets a Lucide name or an emoji; `onClose` runs either way.
 */
export function openIconPicker(anchor, current, onPick, onClose) {
	if (!picker) picker = { root: build(), tab: "icons", names: null };
	close();
	Object.assign(picker, { current, onPick, onClose, tab: /^[a-z0-9-]+$/.test(current) ? "icons" : "emoji" });
	const { root } = picker;
	const search = root.querySelector(".icon-picker__search");
	search.value = "";
	search.oninput = render;
	root.querySelectorAll(".icon-picker__tab").forEach((t) => {
		t.onclick = () => {
			picker.tab = t.dataset.tab;
			render();
			search.focus();
		};
	});
	picker.outside = (e) => {
		if (!root.contains(e.target) && !anchor.contains(e.target)) close();
	};
	picker.keys = (e) => {
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	};
	document.addEventListener("pointerdown", picker.outside, true);
	document.addEventListener("keydown", picker.keys, true);
	root.hidden = false;
	render();
	// Under the icon, kept inside the window.
	const a = anchor.getBoundingClientRect();
	const { width, height } = root.getBoundingClientRect();
	const vw = document.documentElement.clientWidth;
	const vh = document.documentElement.clientHeight;
	root.style.left = `${Math.round(Math.min(Math.max(8, a.left), vw - width - 8))}px`;
	const below = a.bottom + 6;
	root.style.top = `${Math.round(below + height > vh - 8 ? Math.max(8, a.top - height - 6) : below)}px`;
	if (matchMedia("(hover: hover)").matches) search.focus();
	if (!picker.names) {
		loadIconSet()
			.then((names) => {
				picker.names = names;
				if (!root.hidden) render();
			})
			.catch(() => {
				if (!root.hidden && picker.tab === "icons") root.querySelector(".icon-picker__note").textContent = "Icons couldn't load. Try emoji instead.";
			});
	}
}
