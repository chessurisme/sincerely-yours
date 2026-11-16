// One clock per page, with visibility handled in the controller.
import { checkDue } from "../services/reminders.js";
let started = false;
export function startReminderClock() {
 if (started) return; started = true;
 const check = () => checkDue().catch(() => {});
 check(); setInterval(check, 30000);
 document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
}
