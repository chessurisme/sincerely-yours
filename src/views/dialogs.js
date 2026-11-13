// Asking before a link leaves the app (a link to this same site just opens).
import { showSheet } from "./components/sheet.js";

export function showLinkConfirm(url) {
	// A link to this same site (like Show in Canvas) is not stepping out: go straight there.
	try {
		if (new URL(url, location.href).origin === location.origin) {
			location.assign(url);
			return;
		}
	} catch (_) {
		/* not a readable link: ask as usual */
	}
	showSheet({
		tone: "dark",
		title: "Stepping out!",
		text: `This link opens a page outside Sincerely Yours. Your journal will be right here when you come back.\n\nLink: ${url}`,
		actions: [
			{ label: "Cancel", style: "ghost" },
			{ label: "Visit link", style: "white", onClick: () => window.open(url, "_blank", "noopener,noreferrer") },
		],
	});
}
