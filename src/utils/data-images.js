// Search needs the words around pasted pictures, never their encoded pixels.
// Jump to each closing parenthesis instead of backtracking over megabytes of data.
export function withoutDataImages(body) {
	const header = /!\[[^\]]*\]\(data:image\//g;
	const parts = [];
	let from = 0;
	let match;
	while ((match = header.exec(body))) {
		const end = body.indexOf(")", header.lastIndex);
		if (end < 0) break;
		const rest = body.slice(header.lastIndex, end);
		const space = rest.search(/\s/);
		if (!rest || space === 0) continue;
		let next = end + 1;
		if (space > 0) {
			// A quoted title may itself contain a closing parenthesis.
			const title = /^\s+"[^"]*"\)/.exec(body.slice(header.lastIndex + space));
			if (!title) continue;
			next = header.lastIndex + space + title[0].length;
		}
		// A layout mark right after the picture (models/picture-layout.js) goes with it.
		const mark = /^\{:\s*\.(?:full|left|right)\s*\}/.exec(body.slice(next));
		if (mark) next += mark[0].length;
		parts.push(body.slice(from, match.index), " ");
		from = next;
		header.lastIndex = next;
	}
	return from ? parts.join("") + body.slice(from) : body;
}
