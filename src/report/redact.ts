function countCodePoints(value: string): number {
	let count = 0;
	for (const _ of value) {
		count++;
	}
	return count;
}

function escapeControlChar(ch: string): string {
	if (ch === "\n") return "\\n";
	if (ch === "\r") return "\\r";
	if (ch === "\t") return "\\t";
	const code = ch.codePointAt(0);
	if (code === undefined) return ch;
	if (code < 0x20 || code === 0x7f) {
		return `\\x${code.toString(16).padStart(2, "0")}`;
	}
	if (
		(code >= 0x80 && code <= 0x9f) ||
		code === 0x200e ||
		code === 0x200f ||
		(code >= 0x2028 && code <= 0x2029) ||
		(code >= 0x202a && code <= 0x202e) ||
		(code >= 0x2066 && code <= 0x2069)
	) {
		return `\\u${code.toString(16).padStart(4, "0")}`;
	}
	return ch;
}

export function redact(value: string): string {
	return `<redacted:${countCodePoints(value)} chars>`;
}

export function preview(value: string, max = 40): string {
	let out = "";
	let len = 0;
	for (const ch of value) {
		const escaped = escapeControlChar(ch);
		for (const ech of escaped) {
			if (len >= max) {
				return `${out}…`;
			}
			out += ech;
			len++;
		}
	}
	return out;
}
