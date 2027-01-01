// The floating face: Orbit in a round button with no ring, at the bottom left of Home, Cards
// and Index, unless it is hidden in Settings > Orbit. Also its name and red dot wherever they
// show: the tabs at a phone's foot, the side panel. A tap opens the chat (controllers/orbit/chat.js, loaded then). Loaded once the app is
// up and quiet (src/main.js).
import "../../styles/components/orbit-face.css";
import { orbitName, orbitOn, readOrbitOn } from "../../models/orbit-on.js";
import { report } from "../../models/problems.js";
import { toast } from "../../views/components/sheet.js";
import { showOrbit } from "../../views/orbit/alive.js";
import { markOrbit } from "../../views/side.js";
import { parseHash } from "../route.js";
import { faceNow, onOrbit, orbit, readOrbit, readUnread } from "./mood.js";

const SAYS = { wait: "", think: ", which is thinking", answer: ", which has an answer", rest: ", which is resting" };
let face = null;
let open = false; // the chat is open: its own Orbit is enough

/** Home, Cards and Index, with nothing open over them. */
const belongs = (path) => path === "home" || path === "cards" || path === "index" || path.startsWith("index/");

function place() {
	face.hidden = open || !orbitOn() || !orbit.look.bubble || !belongs(parseHash().path);
}

/** Opens the chat, with a card for a new one when it was asked about (a card's Ask Orbit). */
export async function openOrbit(cardId = "") {
	try {
		const chat = await import("./chat.js");
		await chat.openChat({
			cardId,
			onToggle: (on) => {
				open = on;
				place();
				if (!on && !face.hidden) face.focus({ preventScroll: true });
			},
		});
	} catch (e) {
		report("Orbit's chat could not open", e, { part: "App" });
		toast("Orbit needs the internet the first time");
	}
}

function paint() {
	showOrbit(face, { ...faceNow(), round: true });
	const name = orbitName();
	face.setAttribute("aria-label", `Chat with ${name}${orbit.unread ? ", which has a new answer" : SAYS[orbit.mood]}`);
	markOrbit({ on: orbitOn(), name, unread: !!orbit.unread });
}

export async function initOrbitFace() {
	if (face) return;
	face = document.createElement("button");
	face.type = "button";
	face.className = "orbit-fab";
	face.hidden = true;
	face.addEventListener("click", () => openOrbit());
	document.body.append(face);
	window.addEventListener("hashchange", place);
	// A new look, or turned on or off: here, or on another device.
	const again = async () => {
		await readOrbitOn();
		await readOrbit();
		place();
	};
	window.addEventListener("sy-orbit", again);
	window.addEventListener("sy-settings-synced", (e) => e.detail?.includes("orbit") && again());
	onOrbit(paint);
	await readOrbit();
	await readUnread();
	place();
}
