import { type Diagnostic, diag } from "../report/diagnostic.ts";
import { looksSecret, nameLooksSecret } from "../secrets/looks-secret.ts";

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
/** A full line inside a pasted private key or certificate. */
const KEY_BLOCK_LINE_RE = /^[A-Za-z0-9+/]{40,}$/;

const MAX_LINE_BYTES = 65_536;

function utf8ByteLength(text: string, start: number, end: number): number {
	let bytes = 0;
	for (let i = start; i < end; i++) {
		const code = text.charCodeAt(i);
		if (code < 0x80) {
			bytes += 1;
		} else if (code < 0x800) {
			bytes += 2;
		} else if (code >= 0xd800 && code <= 0xdbff) {
			// Surrogate pair: 4 UTF-8 bytes, skip low surrogate
			bytes += 4;
			i++;
		} else {
			bytes += 3;
		}
	}
	return bytes;
}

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
	if (text.charCodeAt(i) === 0x0a || text.charCodeAt(i) === 0x0d) {
		return i + 1;
	}
	return i;
}

function readTrailingCommentAllow(
	text: string,
	i: number,
): { allow: boolean; next: number; invalidCol?: number } {
	const len = text.length;
	while (i < len && isHorizSpace(text.charCodeAt(i))) {
		i++;
	}
	if (i >= len || text.charCodeAt(i) === 0x0a || text.charCodeAt(i) === 0x0d) {
		return { allow: false, next: i };
	}
	if (text.charCodeAt(i) === 0x23) {
		// '#'
		const commentStart = i + 1;
		const end = skipToLineEnd(text, commentStart);
		const comment = text.slice(commentStart, end);
		return { allow: comment.includes("envguard-allow"), next: end };
	}
	return { allow: false, next: skipToLineEnd(text, i), invalidCol: i };
}

export function lastValue(parsed: ParsedFile, key: string): string | undefined {
	for (let i = parsed.entries.length - 1; i >= 0; i--) {
		const entry = parsed.entries[i];
		if (entry !== undefined && entry.key === key) {
			return entry.value;
		}
	}
	return undefined;
}

export function parseDotenv(text: string, file = ".env"): ParsedFile {
	const entries: Entry[] = [];
	const diagnostics: Diagnostic[] = [];
	const firstSeen = new Map<string, number>();

	const len = text.length;
	let i = len > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0;
	let line = 1;
	let keyBlockLine = -1;
	let lineStart = i;
	// Tracks the earliest index from which no unescaped '"' exists,
	// preventing O(N^2) rescans on files with many unterminated quotes.
	let noMoreDoubleQuotesFrom = len;

	while (i < len) {
		const physEnd = skipToLineEnd(text, i);
		if (utf8ByteLength(text, lineStart, physEnd) > MAX_LINE_BYTES) {
			diagnostics.push(
				diag("EG006", "Line exceeds 64 KiB limit", {
					file,
					line,
					column: 1,
				}),
			);
			i = consumeLineBreak(text, physEnd);
			line++;
			lineStart = i;
			continue;
		}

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

		if (i >= len || text.charCodeAt(i) !== 0x3d) {
			if (KEY_BLOCK_LINE_RE.test(key)) keyBlockLine = line;
			diagnostics.push(
				diag("EG006", "Expected '=' after key", {
					file,
					line: keyLine,
					column: keyColumn,
				}),
			);
			i = skipToLineEnd(text, i);
			i = consumeLineBreak(text, i);
			line++;
			lineStart = i;
			continue;
		}

		// The last line of a pasted key block ends in "=" and is often too short to look random.
		const endsKeyBlock =
			keyBlockLine === line - 1 &&
			/^={1,2}[ \t]*(?:[\r\n]|$)/.test(text.slice(i, i + 64));
		if (!KEY_RE.test(key) || nameLooksSecret(key) || endsKeyBlock) {
			// A pasted URL or key block without a name lands here: do not repeat it.
			const hide = endsKeyBlock || key.includes("://") || looksSecret(key);
			const preview = key.length > 32 ? `${key.slice(0, 32)}...` : key;
			diagnostics.push(
				diag(
					"EG006",
					hide
						? "Invalid key (not shown, it may hold a secret)"
						: `Invalid key "${preview}"`,
					{
						file,
						line: keyLine,
						column: keyColumn,
					},
				),
			);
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
		let parseFailed = false;

		if (i < len) {
			const vch = text.charCodeAt(i);
			if (vch === 0x22) {
				// Double-quoted value (may span lines, processes escapes)
				quoted = "double";
				const quoteOpenIndex = i;
				const quoteColumn = quoteOpenIndex - lineStart + 1;
				i++;
				const parts: string[] = [];
				let segStart = i;
				let closed = false;

				if (quoteOpenIndex + 1 < noMoreDoubleQuotesFrom) {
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
						if (c === 0x0a || c === 0x0d) {
							line++;
							lineStart = i + 1;
						}
						i++;
					}
				}

				if (!closed) {
					if (quoteOpenIndex + 1 < noMoreDoubleQuotesFrom) {
						noMoreDoubleQuotesFrom = quoteOpenIndex + 1;
					}
					diagnostics.push(
						diag("EG006", `Unterminated double quote for key "${key}"`, {
							file,
							key,
							line: keyLine,
							column: quoteColumn,
						}),
					);
					i = skipToLineEnd(text, quoteOpenIndex);
					i = consumeLineBreak(text, i);
					line = keyLine + 1;
					lineStart = i;
					continue;
				}

				value = parts.join("");
				const trailing = readTrailingCommentAllow(text, i);
				if (trailing.invalidCol !== undefined) {
					diagnostics.push(
						diag(
							"EG006",
							`Unexpected text after closing quote for key "${key}"`,
							{
								file,
								key,
								line,
								column: trailing.invalidCol - lineStart + 1,
							},
						),
					);
					parseFailed = true;
				}
				allow = trailing.allow;
				i = trailing.next;
			} else if (vch === 0x27 || vch === 0x60) {
				// Single-quoted or backtick-quoted value (literal)
				quoted = vch === 0x27 ? "single" : "backtick";
				const quoteChar = vch;
				const quoteColumn = i - lineStart + 1;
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
				if (!closed) {
					const label = quoted === "single" ? "single quote" : "backtick";
					diagnostics.push(
						diag("EG006", `Unterminated ${label} for key "${key}"`, {
							file,
							key,
							line: keyLine,
							column: quoteColumn,
						}),
					);
					i = skipToLineEnd(text, i);
					i = consumeLineBreak(text, i);
					line = keyLine + 1;
					lineStart = i;
					continue;
				}
				value = text.slice(valStart, i);
				i++;
				const trailing = readTrailingCommentAllow(text, i);
				if (trailing.invalidCol !== undefined) {
					diagnostics.push(
						diag(
							"EG006",
							`Unexpected text after closing quote for key "${key}"`,
							{
								file,
								key,
								line,
								column: trailing.invalidCol - lineStart + 1,
							},
						),
					);
					parseFailed = true;
				}
				allow = trailing.allow;
				i = trailing.next;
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

		if (!parseFailed) {
			const prevLine = firstSeen.get(key);
			if (prevLine !== undefined) {
				diagnostics.push(
					diag(
						"EG005",
						`Duplicate key "${key}" (first defined on line ${prevLine})`,
						{
							file,
							key,
							line: keyLine,
							column: keyColumn,
						},
					),
				);
			} else {
				firstSeen.set(key, keyLine);
			}

			entries.push({
				key,
				value,
				line: keyLine,
				column: keyColumn,
				quoted,
				allow,
			});
		}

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
