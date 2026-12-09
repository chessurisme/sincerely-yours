// Cards made on another device, on their way here: while a sync downloads
// them (controllers/sync.js), a small fetching card says how many are coming,
// so nobody reloads the page to see them. It can't be tapped. Once they are in,
// it goes, and each card shows first as a faux card where it lands
// (views/thread/arrivals.js).
let box = null;
// Its look comes with the first one: most visits never need it.
let styled = null;

function el() {
	if (box) return box;
	box = document.createElement("div");
	box.className = "incoming";
	box.setAttribute("role", "status");
	box.innerHTML = `<span class="incoming__card" aria-hidden="true"><span class="faux__line"></span><span class="faux__line faux__line--short"></span></span><span class="incoming__words"><span class="incoming__title"></span><span class="incoming__from">From your other device</span></span>`;
	box.hidden = true;
	(document.getElementById("app") || document.body).append(box);
	return box;
}

let wanted = 0;

/** `count` cards are coming. */
export function showIncoming(count) {
	if (!count) return hideIncoming();
	wanted = count;
	styled ||= import("../styles/home/incoming.css").catch(() => {});
	styled.then(() => {
		if (!wanted) return;
		const b = el();
		b.querySelector(".incoming__title").textContent = `Fetching ${wanted} new card${wanted === 1 ? "" : "s"}`;
		b.hidden = false;
	});
}

/** They are in (or the sync stopped). */
export function hideIncoming() {
	wanted = 0;
	if (box) box.hidden = true;
}
