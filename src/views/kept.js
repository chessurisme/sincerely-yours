// The "Good find!" screen.
import { $ } from "./dom.js";

// "Good find!": what was shared is a card already. It closes by itself after
// KEPT_MS (held down, it waits); "+ Add details" opens the card.
export const KEPT_MS = 4500;
export const kept = $("#kept");
