// The callout's icon picker: the callout's color (a named one or any color
// on the color wheel), presets (Info, Alert, Tip and more: an icon with its
// color), the person's own presets (saved from here), every Lucide icon (with the lab's beta
// icons) or an emoji, searchable. One popover on <body>, placed under the
// icon that opened it; picking an icon calls back and closes it, picking a
// color changes the callout and leaves the picker open.
import { report } from "../../models/problems.js";
import { calloutColorStyle, CALLOUT_COLORS, CALLOUT_PRESETS, isCustomColor, isLucideIcon } from "../../models/callouts.js";
import { myPresets, removePreset, savePreset } from "../../models/callout-presets.js";
import { searchIcons } from "../../models/icon-search.js";
import { iconSVG, iconSVGNow, loadIconSet, loadIconTags } from "../icons/lucide-set.js";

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
		<div class="icon-picker__colors" role="radiogroup" aria-label="Callout color"></div>
		<div class="icon-picker__presets" role="group" aria-label="Presets"></div>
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

const searchQuery = () => picker.root.querySelector(".icon-picker__search").value.trim().toLowerCase();

/** A new color for the callout, from a swatch or the color wheel. */
function useColor(color) {
	picker.color = color;
	picker.onColor(color);
	renderColors();
	renderPresets(searchQuery());
}

/**
 * The row of colors: the named ones, then the person's own (a color wheel).
 * The one in use is marked; a tap changes it at once.
 */
function renderColors() {
	const box = picker.root.querySelector(".icon-picker__colors");
	box.hidden = !picker.onColor;
	if (!picker.onColor) return;
	const swatches = CALLOUT_COLORS.map((c) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "icon-picker__color";
		if (c.id) b.dataset.color = c.id;
		b.setAttribute("role", "radio");
		b.setAttribute("aria-checked", String(c.id === picker.color));
		b.title = c.label;
		b.setAttribute("aria-label", c.label);
		b.addEventListener("click", () => useColor(c.id));
		return b;
	});
	// Any color at all: the browser's color picker. Shows the color when it's the one in use.
	const custom = isCustomColor(picker.color);
	const wheel = document.createElement("label");
	wheel.className = "icon-picker__color icon-picker__color--custom";
	wheel.title = "Your own color";
	wheel.setAttribute("role", "radio");
	wheel.setAttribute("aria-checked", String(custom));
	if (custom) wheel.style.cssText = calloutColorStyle(picker.color);
	const input = document.createElement("input");
	input.type = "color";
	input.value = custom ? picker.color : "#0e5e63";
	input.setAttribute("aria-label", "Pick your own color");
	// Changes as the color moves, at most once a frame (the editor groups them into one undo).
	let frame = 0;
	input.addEventListener("input", () => {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			picker.color = input.value.toLowerCase();
			picker.onColor(picker.color);
			wheel.style.cssText = calloutColorStyle(picker.color);
			box.querySelectorAll("[role=radio]").forEach((r) => r.setAttribute("aria-checked", String(r === wheel)));
		});
	});
	input.addEventListener("change", () => useColor(input.value.toLowerCase()));
	wheel.append(input);
	box.replaceChildren(...swatches, wheel);
}

/** A preset's icon, drawn: a Lucide icon or an emoji. */
function presetIcon(name) {
	const icon = document.createElement("span");
	icon.className = "icon-picker__preset-icon";
	icon.setAttribute("aria-hidden", "true");
	if (!isLucideIcon(name)) {
		icon.textContent = name;
		return icon;
	}
	icon.innerHTML = iconSVGNow(name);
	if (!icon.innerHTML) iconSVG(name).then((svg) => (icon.innerHTML = svg));
	return icon;
}

/** One preset's button: picking it sets the icon and the color, and closes. */
function presetButton(p) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "icon-picker__preset";
	if (p.color) {
		b.dataset.color = p.color;
		b.style.cssText = calloutColorStyle(p.color);
	}
	b.setAttribute("aria-pressed", String(p.icon === picker.current && p.color === (picker.color || "")));
	const label = document.createElement("span");
	label.className = "icon-picker__preset-label";
	label.textContent = p.label;
	b.append(presetIcon(p.icon), label);
	b.addEventListener("click", () => {
		const pick = picker.onPick;
		close();
		pick(p.icon, p.color);
	});
	return b;
}

function sectionLabel(text) {
	const l = document.createElement("p");
	l.className = "icon-picker__label";
	l.textContent = text;
	return l;
}

/** "Save this look": a name for the callout's icon and color, kept as the person's own preset. */
function saveRow() {
	const row = document.createElement("div");
	row.className = "icon-picker__save";
	const open = document.createElement("button");
	open.type = "button";
	open.className = "icon-picker__save-open";
	open.textContent = "+ Save this look as a preset";
	open.addEventListener("click", () => {
		const form = document.createElement("form");
		form.className = "icon-picker__save-form";
		const name = document.createElement("input");
		name.className = "icon-picker__search";
		name.placeholder = "Name it, like Recipe or Reminder";
		name.maxLength = 30;
		name.setAttribute("aria-label", "Preset name");
		const ok = document.createElement("button");
		ok.type = "submit";
		ok.className = "icon-picker__save-ok";
		ok.textContent = "Save";
		form.append(name, ok);
		form.addEventListener("submit", async (e) => {
			e.preventDefault();
			if (!name.value.trim()) return name.focus();
			picker.mine = await savePreset(name.value, picker.current, picker.color);
			renderPresets(searchQuery());
			picker.root.querySelector(".icon-picker__presets").scrollTop = 0; // the new one is at the top
		});
		row.replaceChildren(form);
		name.focus();
	});
	row.append(open);
	return row;
}

/**
 * Presets: an icon with its color, named. The person's own (each with a
 * button to remove it), then the app's, then "Save this look". All when nothing
 * is searched, else the ones that match.
 */
function renderPresets(query) {
	const box = picker.root.querySelector(".icon-picker__presets");
	// Presets are a callout's looks: a table column's icon has none.
	if (picker.tab !== "icons" || !picker.presets) {
		box.hidden = true;
		return;
	}
	const match = (p) => !query || `${p.label} ${p.id}`.toLowerCase().includes(query);
	const builtIn = CALLOUT_PRESETS.filter(match);
	const mine = (picker.mine || []).filter(match);
	// The person's own come first, where they're seen without scrolling.
	const parts = [];
	if (mine.length) {
		parts.push(sectionLabel("My presets"));
		for (const p of mine) {
			const wrap = document.createElement("div");
			wrap.className = "icon-picker__mine";
			const x = document.createElement("button");
			x.type = "button";
			x.className = "icon-picker__remove";
			x.textContent = "×";
			x.title = `Remove ${p.label}`;
			x.setAttribute("aria-label", `Remove the preset ${p.label}`);
			x.addEventListener("click", async () => {
				picker.mine = await removePreset(p.id);
				renderPresets(searchQuery());
			});
			wrap.append(presetButton(p), x);
			parts.push(wrap);
		}
		if (builtIn.length) parts.push(sectionLabel("Presets"));
	}
	parts.push(...builtIn.map(presetButton));
	// Saving needs the color too, so only where the color can be changed (the editor).
	if (!query && picker.onColor) parts.push(saveRow());
	box.hidden = !parts.length;
	box.replaceChildren(...parts);
}

function render() {
	const { root, tab, current } = picker;
	renderColors();
	renderPresets(searchQuery());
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
	const found = searchIcons(names, picker.tags, query, names.length);
	for (const name of found.slice(0, MAX_ICONS)) cell(name, iconSVGNow(name), name.replace(/-/g, " "));
	note.textContent = !found.length
		? root.querySelector(".icon-picker__presets").hidden
			? "No icon by that name."
			: ""
		: found.length > MAX_ICONS
			? `${found.length - MAX_ICONS} more. Search to narrow them down.`
			: "";
}

/**
 * Opens the picker under `anchor` (an element). `current` is the icon in use;
 * `onPick(icon, color)` gets a Lucide name or an emoji, and a color too when
 * a preset was picked (else `color` is undefined); `onClose` runs either way.
 * With `onColor`, the picker also shows the colors, `color` the one in use.
 * `presets: false` leaves out the callout presets (a table column's icon).
 */
export function openIconPicker(anchor, current, onPick, onClose, { color = "", onColor = null, presets = true } = {}) {
	if (!picker) picker = { root: build(), tab: "icons", names: null };
	close();
	Object.assign(picker, { current, onPick, onClose, color, onColor, presets, tab: !current || /^[a-z0-9-]+$/.test(current) ? "icons" : "emoji" });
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
	// The person's own presets come from the settings store.
	myPresets().then((list) => {
		picker.mine = list;
		if (!root.hidden) renderPresets(searchQuery());
	});
	// What the icons are tagged with, so "home" finds the house; names alone if it can't load.
	if (!picker.tags) {
		loadIconTags()
			.then((tags) => {
				picker.tags = tags;
				if (!root.hidden && picker.names) render();
			})
			.catch(() => {});
	}
	if (!picker.names) {
		loadIconSet()
			.then((names) => {
				picker.names = names;
				if (!root.hidden) render();
			})
			.catch((e) => {
				report("The icons did not load", e, { level: "warn", part: "App" });
				if (!root.hidden && picker.tab === "icons") root.querySelector(".icon-picker__note").textContent = "Icons couldn't load. Try emoji instead.";
			});
	}
}
