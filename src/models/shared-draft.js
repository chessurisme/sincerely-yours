// A second incoming share must not discard an unanswered earlier one.
export function combineSharedDraft(previous, next) {
	if (!previous) return next;
	return { ...next, title: next.title || previous.title || "", text: [previous.text, next.text].filter(Boolean).join("\n\n"), files: [...(previous.files || []), ...(next.files || [])], card: previous.text || previous.files?.length ? null : next.card };
}
