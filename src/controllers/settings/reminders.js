import { askPermission, permissionState, syncBackground } from "../../services/reminders.js";
// Settings > Notifications: turning reminders on and adding them.
import * as rem from "../../models/reminders.js";
import { toast } from "../../views/components/sheet.js";
import { openPicker } from "../../views/components/timepicker.js";
import { addRemBtn, renderReminders, toggleRem } from "../../views/settings/reminders.js";

export function initSettingsReminders() {
	document.addEventListener("reminder:edit", (event) => {
		const reminder = rem.getReminders().times.find((entry) => entry.id === event.detail);
		if (!reminder) return;
		openPicker({ hour: reminder.hour, minute: reminder.minute,
			onSave: async ({ hour, minute }) => { await rem.updateReminder(reminder.id, hour, minute); syncBackground(); renderReminders(); },
			onDelete: async () => { await rem.removeReminder(reminder.id); syncBackground(); renderReminders(); },
		});
	});
	toggleRem.addEventListener("click", async () => {
		const r = rem.getReminders();
		const want = !r.enabled;
		const ok = !want || await askPermission();
		if (ok) { await rem.setEnabled(want); syncBackground(); }
		if (want && !ok) {
			const p = permissionState();
			toast(
				p === "denied"
					? "Notifications are blocked for this site in your browser settings."
					: p === "unsupported"
						? "This browser cannot show notifications."
						: "Allow notifications to turn reminders on.",
			);
		}
		renderReminders();
	});

	addRemBtn.addEventListener("click", () => {
		openPicker({
			hour: 8,
			minute: 15,
			deleteLabel: "Cancel",
			onSave: async ({ hour, minute }) => {
				await rem.addReminder(hour, minute);
				syncBackground();
				renderReminders();
			},
		});
	});
}
