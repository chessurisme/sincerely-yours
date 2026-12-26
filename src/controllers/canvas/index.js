// The board's controllers are needed on the Canvas route, not on every open.
import { report } from "../../models/problems.js";
import { toast } from "../../views/components/sheet.js";
let loading = null, module = null, generation = 0;
const load = () => loading ||= import("./canvas.js").then((m) => { m.initCanvas(); module = m; return m; }).catch((e) => { loading = null; throw e; });
export function initCanvas() {}
export async function openCanvas(id = "") {
	const token = ++generation;
	try { const m = await load(); if (token === generation) return m.openCanvas(id); }
	catch (e) { report("The canvas could not open", e, { part: "Canvas" }); toast("Canvas could not open. Check your connection and try again."); }
}
export function closeCanvas() { generation++; module?.closeCanvas(); }
