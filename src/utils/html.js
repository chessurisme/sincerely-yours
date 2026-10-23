// Escaping text for HTML.

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHTML = (s) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
