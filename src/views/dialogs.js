// Asking before a link leaves the app.
import { showSheet } from "./components/sheet.js";

export function showLinkConfirm(url) {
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
