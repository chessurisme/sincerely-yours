// The floating face: Orbit in a round button, at the bottom left of Home, Cards and Index.
// A tap opens the chat (controllers/orbit/chat.js, loaded then). Loaded once the app is
// up and quiet (src/main.js).
import "../../styles/components/orbit-face.css";
import { orbitOn, readOrbitOn } from "../../models/orbit-on.js";
import { report } from "../../models/problems.js";
import { toast } from "../../views/components/sheet.js";
import { showOrbit } from "../../views/orbit/alive.js";
import { parseHash } from "../route.js";
import { faceNow, onOrbit, orbit, readOrbit } from "./mood.js";

const SAYS = { wait: "Chat with Orbit", think: "Chat with Orbit, which is thinking", answer: "Chat with Orbit, which has an answer", rest: "Chat with Orbit, which is resting" };
let face = null;
let open = false; // the chat is open: its own Orbit is enough

/** Home, Cards and Index, with nothing open over them. */
const belongs = (path) => path === "home" || path === "cards" || path === "index" || path.startsWith("index/");

function place() {
	face.hidden = open || !orbitOn() || !belongs(parseHash().path);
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
	face.setAttribute("aria-label", SAYS[orbit.mood]);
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
		place();
		await readOrbit();
	};
	window.addEventListener("sy-orbit", again);
	window.addEventListener("sy-settings-synced", (e) => e.detail?.includes("orbit") && again());
	onOrbit(paint);
	await readOrbit();
	place();
}
