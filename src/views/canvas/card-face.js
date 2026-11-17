// A canvas card's face on Cards. The drawing code (the Canvas model and its
// renderer) is only needed when there is a canvas card to show: it loads the
// first time one is, and the face holds a quiet space until it is drawn. Once
// loaded, faces are drawn at once.
let drawer = null;
let loading = null;

export function canvasCardEl(n) {
	const box = document.createElement("div");
	box.className = "cv-face";
	if (drawer) {
		drawer.drawCanvasFace(box, n);
		return box;
	}
	box.classList.add("cv-face--loading");
	loading ||= import("./card-face-draw.js").then((m) => (drawer = m));
	loading.then(
		(m) => {
			box.classList.remove("cv-face--loading");
			m.drawCanvasFace(box, n);
		},
		() => {
			loading = null;
			box.classList.replace("cv-face--loading", "cv-face--empty");
			box.textContent = "A canvas";
		},
	);
	return box;
}
