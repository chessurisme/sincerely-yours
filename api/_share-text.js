// A shared note's words, drawn as formatted text on the public page. The words
// came from a stranger's point of view, so nothing in them may run: HTML is
// switched off (markdown-it writes it out as plain text), only web and mail
// addresses become links, pictures are left out (the page has one cover of its
// own) and every link opens in a new tab without telling the site where it
// came from.
import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: false, linkify: true, breaks: true, typographer: false });

// A picture in the words would be a request to some other site from whoever
// opens the link.
md.renderer.rules.image = () => "";

// markdown-it already refuses javascript:, vbscript: and most data: addresses
// in links; this keeps only http, https and mailto, which is all a note needs.
const SAFE_LINK = /^(https?:|mailto:)/i;
const defaultLinkOpen = md.renderer.rules.link_open || ((tokens, i, options, _env, self) => self.renderToken(tokens, i, options));
md.renderer.rules.link_open = (tokens, i, options, env, self) => {
	const token = tokens[i];
	const href = token.attrGet("href") || "";
	if (!SAFE_LINK.test(href)) {
		token.attrSet("href", "#");
	}
	token.attrSet("target", "_blank");
	token.attrSet("rel", "noopener noreferrer nofollow");
	return defaultLinkOpen(tokens, i, options, env, self);
};

/** The note's markdown as safe HTML. */
export function renderText(markdown) {
	return md.render(typeof markdown === "string" ? markdown : "");
}
