export function escapeMd(line) {
	return line
		.replace(/([\\`*_[\]<>|~])/g, "\\$1")
		.replace(/==/g, "=\\=")
		.replace(/\+\+/g, "+\\+")
		.replace(/^(\s*)(#{1,6}\s|[-+]\s|\d+[.)]\s|>)/, "$1\\$2");
}
