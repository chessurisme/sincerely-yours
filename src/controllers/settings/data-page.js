// Draws Settings > Data. Apart from its buttons (data.js), since a sync draws it
// too and the buttons start syncs.
import { paintData } from "../../views/settings/data.js";
import { paintBackupLock } from "./backup-password.js";
import { paintBackupStatus } from "./backup-status.js";
import { renderDriveUsage } from "./usage.js";

/** The Data page, and the Drive storage figures the Usage page shows. */
export function renderData() {
	paintData();
	paintBackupLock();
	paintBackupStatus();
	renderDriveUsage();
}
