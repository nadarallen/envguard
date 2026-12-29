export interface SanitizeOptions {
	preserveNewlines?: boolean;
}

/**
 * Escapes ASCII control characters (C0, DEL, and C1 U+0080-U+009F) so
 * untrusted keys, file names, and messages cannot inject terminal escapes
 * or log-forging sequences.
 */
export function sanitizeText(
	value: string,
	options: SanitizeOptions = {},
): string {
	const preserveNewlines = options.preserveNewlines === true;
	let out = "";
	for (const ch of value) {
		if (ch === "\n") {
			out += preserveNewlines ? "\n" : "\\n";
		} else if (ch === "\r") {
			out += preserveNewlines ? "\r" : "\\r";
		} else if (ch === "\t") {
			out += "\\t";
		} else {
			const code = ch.codePointAt(0);
			if (
				code !== undefined &&
				(code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f))
			) {
				out += `\\x${code.toString(16).padStart(2, "0")}`;
			} else {
				out += ch;
			}
		}
	}
	return out;
}
