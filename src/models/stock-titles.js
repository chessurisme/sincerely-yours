// Titles that say nothing about a card: what apps and sites write when they have no
// name for what was shared ("Take a look!", "Check out this Pin from…"). No DOM, tested.

const STOCK_TITLE = /^(?:take a look|check (?:this|it) out|check out this (?:pin|post|board)\b.*|(?:pinterest|instagram) (?:carousel|post|pin)|pinterest|this pin (?:was|is)\b.*|pin (?:by|from) .*|look at this|look what i found|see this|have a look|shared? (?:from|via|with) .{0,40}|sent from .{0,40}|image|photo|picture|screenshot|untitled|img[_-]?\d*)$/i;

/** The title, or "" when it's only a stock line (emoji and trailing marks aside). */
export function realTitle(t) {
	const bare = (t || "")
		.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
		.replace(/[\s!.:…-]+$/u, "")
		.trim();
	return !bare || STOCK_TITLE.test(bare) ? "" : t.trim();
}

/**
 * The title a card gets when the AI has a new one for its link: the AI's, while the
 * card still wears the link's own title or a stock line. One the person typed stays.
 */
export function titleAfterAi(note, aiTitle) {
	const mine = (note.title || "").trim();
	const untouched = !realTitle(mine) || mine === (note.article?.title || "").trim();
	return aiTitle && untouched ? aiTitle : note.title;
}
