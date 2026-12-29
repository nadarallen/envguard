import type { Diagnostic } from "../report/diagnostic.ts";

export type QuoteKind = "none" | "single" | "double" | "backtick";

export interface Entry {
	key: string;
	value: string;
	line: number;
	column: number;
	quoted: QuoteKind;
	allow: boolean;
}

export interface ParsedFile {
	file: string;
	entries: Entry[];
	diagnostics: Diagnostic[];
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

function isHorizSpace(ch: number): boolean {
	return ch === 0x20 || ch === 0x09; // ' ' or '\t'
}

function skipToLineEnd(text: string, i: number): number {
	const len = text.length;
	while (i < len) {
		const ch = text.charCodeAt(i);
		if (ch === 0x0a || ch === 0x0d) break;
		i++;
	}
	return i;
}

function consumeLineBreak(text: string, i: number): number {
	if (i >= text.length) return i;
	if (text.charCodeAt(i) === 0x0d && text.charCodeAt(i + 1) === 0x0a) {
		return i + 2;
	}
	if (text.charCodeAt(i) === 0x0a) {
		return i + 1;
	}
	return i;
}

function readTrailingCommentAllow(
	text: string,
	i: number,
): { allow: boolean; next: number } {
	const len = text.length;
	while (i < len && isHorizSpace(text.charCodeAt(i))) {
		i++;
	}
	if (i < len && text.charCodeAt(i) === 0x23) {
		// '#'
		const commentStart = i + 1;
		const end = skipToLineEnd(text, commentStart);
		const comment = text.slice(commentStart, end);
		return { allow: comment.includes("envguard-allow"), next: end };
	}
	return { allow: false, next: skipToLineEnd(text, i) };
}

export function parseDotenv(text: string, file = ".env"): ParsedFile {
	const entries: Entry[] = [];
	const diagnostics: Diagnostic[] = [];

	const len = text.length;
	let i = len > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0;
	let line = 1;
	let lineStart = i;

	while (i < len) {
		// Skip leading horizontal whitespace on the line
		while (i < len && isHorizSpace(text.charCodeAt(i))) {
			i++;
		}
		if (i >= len) break;

		const ch = text.charCodeAt(i);
		if (ch === 0x0a || ch === 0x0d) {
			i = consumeLineBreak(text, i);
			line++;
			lineStart = i;
			continue;
		}
		if (ch === 0x23) {
			// Full-line comment
			i = skipToLineEnd(text, i);
			i = consumeLineBreak(text, i);
			line++;
			lineStart = i;
			continue;
		}

		// Optional `export ` prefix
		if (
			text.startsWith("export", i) &&
			i + 6 < len &&
			isHorizSpace(text.charCodeAt(i + 6))
		) {
			i += 6;
			while (i < len && isHorizSpace(text.charCodeAt(i))) {
				i++;
			}
		}

		const keyStart = i;
		const keyLine = line;
		const keyColumn = keyStart - lineStart + 1;

		while (i < len) {
			const c = text.charCodeAt(i);
			if (isHorizSpace(c) || c === 0x3d || c === 0x0a || c === 0x0d) {
				break;
			}
			i++;
		}
		const key = text.slice(keyStart, i);

		// Skip horizontal whitespace after key
		while (i < len && isHorizSpace(text.charCodeAt(i))) {
			i++;
		}

		if (i >= len || text.charCodeAt(i) !== 0x3d || !KEY_RE.test(key)) {
			// Invalid line or key (EG006 will be reported in T1.2)
			i = skipToLineEnd(text, i);
			i = consumeLineBreak(text, i);
			line++;
			lineStart = i;
			continue;
		}

		// Consume '=' and horizontal whitespace before value
		i++;
		while (i < len && isHorizSpace(text.charCodeAt(i))) {
			i++;
		}

		let value = "";
		let quoted: QuoteKind = "none";
		let allow = false;

		if (i < len) {
			const vch = text.charCodeAt(i);
			if (vch === 0x22) {
				// Double-quoted value (may span lines, processes escapes)
				quoted = "double";
				i++;
				const parts: string[] = [];
				let segStart = i;
				let closed = false;

				while (i < len) {
					const c = text.charCodeAt(i);
					if (c === 0x22) {
						parts.push(text.slice(segStart, i));
						i++;
						closed = true;
						break;
					}
					if (c === 0x5c && i + 1 < len) {
						// Escape sequence
						const next = text.charCodeAt(i + 1);
						let escaped: string | undefined;
						if (next === 0x6e)
							escaped = "\n"; // \n
						else if (next === 0x72)
							escaped = "\r"; // \r
						else if (next === 0x74)
							escaped = "\t"; // \t
						else if (next === 0x5c)
							escaped = "\\"; // \\
						else if (next === 0x22) escaped = '"'; // \"

						if (escaped !== undefined) {
							parts.push(text.slice(segStart, i), escaped);
							i += 2;
							segStart = i;
							continue;
						}
						// Unknown escape keeps its backslash
						i += 2;
						continue;
					}
					if (c === 0x0d && text.charCodeAt(i + 1) === 0x0a) {
						// CRLF inside double quotes becomes single \n
						parts.push(text.slice(segStart, i), "\n");
						i += 2;
						line++;
						lineStart = i;
						segStart = i;
						continue;
					}
					if (c === 0x0a) {
						line++;
						lineStart = i + 1;
					}
					i++;
				}

				if (!closed) {
					parts.push(text.slice(segStart, i));
				}
				value = parts.join("");

				if (closed) {
					const trailing = readTrailingCommentAllow(text, i);
					allow = trailing.allow;
					i = trailing.next;
				}
			} else if (vch === 0x27 || vch === 0x60) {
				// Single-quoted or backtick-quoted value (literal)
				quoted = vch === 0x27 ? "single" : "backtick";
				const quoteChar = vch;
				i++;
				const valStart = i;
				let closed = false;
				while (i < len) {
					const c = text.charCodeAt(i);
					if (c === quoteChar) {
						closed = true;
						break;
					}
					if (c === 0x0a || c === 0x0d) {
						break;
					}
					i++;
				}
				value = text.slice(valStart, i);
				if (closed) {
					i++;
					const trailing = readTrailingCommentAllow(text, i);
					allow = trailing.allow;
					i = trailing.next;
				}
			} else if (vch === 0x23) {
				// Empty unquoted value followed immediately by '#'
				const trailing = readTrailingCommentAllow(text, i);
				allow = trailing.allow;
				i = trailing.next;
			} else if (vch !== 0x0a && vch !== 0x0d) {
				// Unquoted value
				const valStart = i;
				let valEnd = i;
				while (i < len) {
					const c = text.charCodeAt(i);
					if (c === 0x0a || c === 0x0d) {
						valEnd = i;
						break;
					}
					if (
						c === 0x23 &&
						i > valStart &&
						isHorizSpace(text.charCodeAt(i - 1))
					) {
						valEnd = i - 1;
						const trailing = readTrailingCommentAllow(text, i);
						allow = trailing.allow;
						i = trailing.next;
						break;
					}
					i++;
					valEnd = i;
				}
				while (valEnd > valStart && isHorizSpace(text.charCodeAt(valEnd - 1))) {
					valEnd--;
				}
				value = text.slice(valStart, valEnd);
			}
		}

		entries.push({
			key,
			value,
			line: keyLine,
			column: keyColumn,
			quoted,
			allow,
		});

		if (
			i < len &&
			(text.charCodeAt(i) === 0x0a || text.charCodeAt(i) === 0x0d)
		) {
			i = consumeLineBreak(text, i);
			line++;
			lineStart = i;
		}
	}

	return { file, entries, diagnostics };
}
