// One clock per page, with visibility handled in the controller.
import { noted } from "../models/problems.js";
import { checkDue } from "../services/reminders.js";
let started = false;
export function startReminderClock() {
 if (started) return; started = true;
 const check = () => checkDue().catch(noted("The reminders could not be checked", { part: "Reminders" }));
 check(); setInterval(check, 30000);
 document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
}
