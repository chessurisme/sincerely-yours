// A "underline" mark for the body editor (`++text++`), since Markdown has no
// standard underline syntax. The micromark tokenizer, mdast extension, and
// remark plugin below are adapted from shlroland's micromark-extension-
// highlight-mark / mdast-util-highlight-mark / remark-highlight-mark (MIT) —
// the same "doubled-delimiter" pattern used for `==highlight==`, retargeted
// to the `+` character and an "underline" mdast node instead of "highlight".
// See highlight-mark.js for the (much shorter) Milkdown mark wiring these
// packages make possible directly.
import { markRule } from "@milkdown/kit/prose";
import { toggleMark } from "@milkdown/kit/prose/commands";
import { $command, $inputRule, $markSchema, $remark } from "@milkdown/kit/utils";
import { splice } from "micromark-util-chunked";
import { classifyCharacter } from "micromark-util-classify-character";
import { resolveAll } from "micromark-util-resolve-all";
import { codes, constants, types } from "micromark-util-symbol";

// ---- micromark: tokenizes `++text++` into enter/exit events --------------

const UNDERLINE_SEQUENCE_TEMPORARY = "underlineSequenceTemporary";
const UNDERLINE_SEQUENCE = "underlineSequence";
const UNDERLINE = "underline";
const UNDERLINE_TEXT = "underlineText";

function underlineMark() {
	const tokenizer = { name: "underline", tokenize: tokenizeUnderline, resolveAll: resolveAllUnderline };
	return {
		text: { [codes.plusSign]: tokenizer },
		insideSpan: { null: [tokenizer] },
		attentionMarkers: { null: [codes.plusSign] },
	};

	function resolveAllUnderline(events, context) {
		let index = -1;
		while (++index < events.length) {
			if (events[index][0] === "enter" && events[index][1].type === UNDERLINE_SEQUENCE_TEMPORARY && events[index][1]._close) {
				let open = index;
				while (open--) {
					if (
						events[open][0] === "exit" &&
						events[open][1].type === UNDERLINE_SEQUENCE_TEMPORARY &&
						events[open][1]._open &&
						events[index][1].end.offset - events[index][1].start.offset === events[open][1].end.offset - events[open][1].start.offset
					) {
						events[index][1].type = UNDERLINE_SEQUENCE;
						events[open][1].type = UNDERLINE_SEQUENCE;
						const underline = {
							type: UNDERLINE,
							start: Object.assign({}, events[open][1].start),
							end: Object.assign({}, events[index][1].end),
						};
						const text = {
							type: UNDERLINE_TEXT,
							start: Object.assign({}, events[open][1].end),
							end: Object.assign({}, events[index][1].start),
						};
						const nextEvents = [
							["enter", underline, context],
							["enter", events[open][1], context],
							["exit", events[open][1], context],
							["enter", text, context],
						];
						const insideSpan = context.parser.constructs.insideSpan.null;
						if (insideSpan) {
							splice(nextEvents, nextEvents.length, 0, resolveAll(insideSpan, events.slice(open + 1, index), context));
						}
						splice(nextEvents, nextEvents.length, 0, [
							["exit", text, context],
							["enter", events[index][1], context],
							["exit", events[index][1], context],
							["exit", underline, context],
						]);
						splice(events, open - 1, index - open + 3, nextEvents);
						index = open + nextEvents.length - 2;
						break;
					}
				}
			}
		}
		index = -1;
		while (++index < events.length) {
			if (events[index][1].type === UNDERLINE_SEQUENCE_TEMPORARY) events[index][1].type = types.data;
		}
		return events;
	}

	function tokenizeUnderline(effects, ok, nok) {
		const previous = this.previous;
		const events = this.events;
		let size = 0;
		return start;

		function start(code) {
			if (previous === codes.plusSign && events[events.length - 1][1].type !== types.characterEscape) {
				return nok(code);
			}
			effects.enter(UNDERLINE_SEQUENCE_TEMPORARY);
			return more(code);
		}

		function more(code) {
			const before = classifyCharacter(previous);
			if (code === codes.plusSign) {
				if (size > 1) return nok(code);
				effects.consume(code);
				size++;
				return more;
			}
			if (size < 2) return nok(code);
			const token = effects.exit(UNDERLINE_SEQUENCE_TEMPORARY);
			const after = classifyCharacter(code);
			token._open = !after || (after === constants.attentionSideAfter && Boolean(before));
			token._close = !before || (before === constants.attentionSideAfter && Boolean(after));
			return ok(code);
		}
	}
}

// ---- mdast: fromMarkdown / toMarkdown extensions --------------------------

function enterUnderline(token) {
	this.enter({ type: "underline", children: [] }, token);
}
function exitUnderline(token) {
	this.exit(token);
}
const underlineFromMarkdown = {
	canContainEols: ["underline"],
	enter: { underline: enterUnderline },
	exit: { underline: exitUnderline },
};

function peekUnderline() {
	return "+";
}
function handleUnderline(node, _parent, state, info) {
	const marker = "+";
	const tracker = state.createTracker(info);
	const exit = state.enter("underline");
	let value = tracker.move(marker + marker);
	value += tracker.move(state.containerPhrasing(node, { before: value, after: marker, ...tracker.current() }));
	value += tracker.move(marker + marker);
	exit();
	return value;
}
handleUnderline.peek = peekUnderline;

const underlineToMarkdown = {
	unsafe: [{ character: "+", inConstruct: "phrasing" }],
	handlers: { underline: handleUnderline },
};

// ---- unified/remark plugin: wires the two extensions above into Milkdown's
//      shared markdown<->mdast pipeline (same shape as remark-highlight-mark) --

function remarkUnderline() {
	const data = this.data();
	const add = (field, value) => {
		const list = data[field] || (data[field] = []);
		list.push(value);
	};
	add("micromarkExtensions", underlineMark());
	add("fromMarkdownExtensions", underlineFromMarkdown);
	add("toMarkdownExtensions", underlineToMarkdown);
}

// ---- Milkdown mark, mirroring highlight-mark.js ----------------------------

export const underlineSchema = $markSchema("underline", () => ({
	parseDOM: [{ tag: "u" }, { style: "text-decoration", getAttrs: (value) => value === "underline" }],
	toDOM: () => ["u", 0],
	parseMarkdown: {
		match: (node) => node.type === "underline",
		runner: (state, node, markType) => {
			state.openMark(markType);
			state.next(node.children);
			state.closeMark(markType);
		},
	},
	toMarkdown: {
		match: (mark) => mark.type.name === "underline",
		runner: (state, mark) => {
			state.withMark(mark, "underline");
		},
	},
}));

export const toggleUnderlineCommand = $command("ToggleUnderline", (ctx) => () => toggleMark(underlineSchema.type(ctx)));

const underlineInputRule = $inputRule((ctx) => markRule(/(?<![\w:/])(\+\+)([^+]+)\1(?!\w|\/)$/, underlineSchema.type(ctx)));

const remarkUnderlinePlugin = $remark("remarkUnderline", () => remarkUnderline);

export function underlineFeature(editor) {
	editor.use([remarkUnderlinePlugin, underlineSchema, toggleUnderlineCommand, underlineInputRule]);
}
