// What /api/firecrawl may ask Firecrawl's JSON extraction for. The schemas
// live here, on the server, so the app can only spend credits on these
// questions, never on a prompt of its own. (Vercel ignores files whose names
// start with "_" as functions.)

export const CARD_TYPES = ["ai-chat", "article", "image", "video", "pdf", "reddit", "product", "music", "album", "playlist", "font", "carousel", "recipe", "book", "movies", "repo", "webpage"];

const str = (description) => ({ type: ["string", "null"], description: `${description} Null if not found.` });
const list = (description) => ({ type: "array", items: { type: "string" }, description });

// Every card: what it is, a summary and tags.
const BASE = {
	summary: { type: "string", description: "One short sentence, at most 25 words, opening with 'This' and what the page is (This article, This recipe, This product), then its real content, not only its topic." },
	tags: list("3 to 6 short lowercase topic tags, one or two words each, most specific first."),
	title: str("The title of the main thing on the page (the article, recipe, product, book, film...), not the site name."),
};

// Fields per card type, added when the app already knows (or guesses) the type.
const EXTRA = {
	article: {
		author: str("The author's name(s)."),
		publishedAt: str("Publication date as ISO 8601."),
		publication: str("The publication or blog name."),
		coverImage: str("Absolute URL of the article's main image."),
	},
	recipe: {
		servings: str("How many servings or the yield."),
		prepTime: str("Preparation time, e.g. '15 minutes'."),
		cookTime: str("Cooking time."),
		totalTime: str("Total time."),
		ingredients: list("Every ingredient line with its amount, as written."),
		equipment: list("Tools and cookware needed; infer them from the steps when no list is given."),
		steps: list("Every step of the method, in order, as written."),
		coverImage: str("Absolute URL of the dish's photo."),
	},
	product: {
		brand: str("The brand, maker or shop."),
		price: { type: ["number", "null"], description: "The current price as a number. Null if not found." },
		currency: str("ISO 4217 currency code, e.g. USD."),
		availability: str("In stock, sold out, pre-order..."),
		images: list("Absolute URLs of the product's photos."),
	},
	book: {
		authors: list("The book's authors."),
		isbn13: str("ISBN-13 digits only."),
		isbn10: str("ISBN-10."),
		publisher: str("The publisher."),
		published: str("Publication date or year."),
		pages: { type: ["integer", "null"], description: "Number of pages. Null if not found." },
		coverImage: str("Absolute URL of the cover."),
	},
	movies: {
		year: { type: ["integer", "null"], description: "Release year. Null if not found." },
		directors: list("Directors."),
		cast: list("Main cast, up to 8."),
		genres: list("Genres."),
		imdbId: str("The IMDb id like tt0123456."),
		poster: str("Absolute URL of the poster."),
	},
	webpage: {
		coverImage: str("Absolute URL of the page's main image."),
	},
};

const TYPE_FIELD = { type: { type: "string", enum: CARD_TYPES, description: "What the page mainly is. 'article' for a readable piece of writing; 'webpage' for a home page, app, shop front or anything else." } };

/** The JSON-format schema for a request, or null for an unknown name. */
export function schemaFor(name) {
	// Only the summary, tags and title: for pages whose content code reads (chats, playlists).
	if (name === "summary") return { type: "object", properties: BASE, required: ["summary", "tags"] };
	// Classify and extract in one call: the type, the article fields, and a
	// recipe's or product's own fields in case it's one of those.
	if (name === "card") {
		const { coverImage: _r, ...recipe } = EXTRA.recipe;
		const { images: _p, ...product } = EXTRA.product;
		return { type: "object", properties: { ...TYPE_FIELD, ...BASE, ...EXTRA.article, ...recipe, ...product }, required: ["type", "summary", "tags"] };
	}
	if (EXTRA[name]) return { type: "object", properties: { ...BASE, ...EXTRA[name] }, required: ["summary", "tags"] };
	return null;
}
