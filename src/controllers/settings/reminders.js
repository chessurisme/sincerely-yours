// Settings > Notifications: turning reminders on and adding them.
import * as rem from "../../models/reminders.js";
import { toast } from "../../views/components/sheet.js";
import { openPicker } from "../../views/components/timepicker.js";
import { addRemBtn, renderReminders, toggleRem } from "../../views/settings/reminders.js";

export function initSettingsReminders() {
	toggleRem.addEventListener("click", async () => {
		const r = rem.getReminders();
		const want = !r.enabled;
		const ok = await rem.setEnabled(want);
		if (want && !ok) {
			const p = rem.permissionState();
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
				renderReminders();
			},
		});
	});
}
