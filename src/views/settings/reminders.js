// Settings > Notifications: the reminders list.
import * as rem from "../../models/reminders.js";
import { openPicker } from "../components/timepicker.js";
import { $ } from "../dom.js";

export const toggleRem = $("#toggle-reminders");
const remList = $("#reminders");
export const addRemBtn = $("#add-reminder");

function isInstalled() {
	return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

export function renderReminders() {
	const r = rem.getReminders();
	toggleRem.setAttribute("aria-checked", String(r.enabled));
	addRemBtn.disabled = !r.enabled;
	$("#install-note").hidden = isInstalled();
	// iOS can't wake a closed web app for a reminder: say so there.
	$("#ios-reminder-note").hidden = !(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
	remList.innerHTML = "";
	if (!r.times.length) {
		remList.innerHTML = '<li class="reminders__empty">No reminders yet.</li>';
	}
	r.times.forEach((t) => {
		const d = rem.describe(t);
		const li = document.createElement("li");
		li.className = "reminder" + (r.enabled ? "" : " reminder--off");
		li.innerHTML = `
      <div class="reminder__text"><div class="reminder__label"></div><div class="reminder__time"></div></div>
      <button class="iconbtn reminder__edit" type="button" aria-label="Edit reminder" ${r.enabled ? "" : "disabled"}>
        <svg class="icon icon--16"><use href="#i-pencil"/></svg>
      </button>`;
		li.querySelector(".reminder__label").textContent = d.label;
		li.querySelector(".reminder__time").textContent = d.time;
		li.querySelector(".reminder__edit").addEventListener("click", () => {
			openPicker({
				hour: t.hour,
				minute: t.minute,
				onSave: async ({ hour, minute }) => {
					await rem.updateReminder(t.id, hour, minute);
					renderReminders();
				},
				onDelete: async () => {
					await rem.removeReminder(t.id);
					renderReminders();
				},
			});
		});
		remList.appendChild(li);
	});
}
