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
	if (code !== undefined && (code < 0x20 || code === 0x7f)) {
		return `\\x${code.toString(16).padStart(2, "0")}`;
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
