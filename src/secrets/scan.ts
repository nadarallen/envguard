import { type ParsedFile, parseDotenv } from "../parse/dotenv.ts";
import { type Diagnostic, diag, type RuleCode } from "../report/diagnostic.ts";
import { isHighEntropy } from "./entropy.ts";
import { isPlaceholder, matchKnownPattern } from "./patterns.ts";

export type ScanMode = "env" | "example" | "generic";

export interface ScanOptions {
	file: string;
	mode: ScanMode;
	secretKeys?: Set<string>;
}

export type SkipReason = "binary" | "too-large";

const MAX_FILE_BYTES = 1024 * 1024; // 1 MiB
const SECRET_KEY_RE =
	/(SECRET|TOKEN|KEY|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API)/i;

interface ValueFinding {
	kind: "pattern" | "entropy";
	label: string;
}

/**
 * Returns a skip reason if the text is binary (contains NUL) or exceeds 1 MiB.
 */
export function checkSkippable(text: string): SkipReason | null {
	if (text.includes("\0")) {
		return "binary";
	}
	if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) {
		return "too-large";
	}
	return null;
}

function checkValue(value: string): ValueFinding | null {
	if (value.trim() === "" || isPlaceholder(value)) {
		return null;
	}
	const pattern = matchKnownPattern(value);
	if (pattern !== null) {
		return { kind: "pattern", label: pattern.label };
	}
	if (isHighEntropy(value)) {
		return { kind: "entropy", label: "High-entropy value" };
	}
	return null;
}

function ruleForFinding(mode: ScanMode, kind: ValueFinding["kind"]): RuleCode {
	if (mode === "example") {
		return "EG023";
	}
	return kind === "pattern" ? "EG020" : "EG021";
}

function formatMessage(
	label: string,
	file: string,
	line: number,
	key?: string,
): string {
	if (key !== undefined) {
		return `${label} detected for "${key}" in ${file}:${line}`;
	}
	return `${label} detected in ${file}:${line}`;
}

function splitLines(text: string): string[] {
	return text.split(/\r\n|\r|\n/);
}

function hasAllowComment(lineText: string): boolean {
	let quote: string | null = null;
	let escaped = false;
	for (let i = 0; i < lineText.length; i++) {
		const ch = lineText[i] ?? "";
		if (escaped) {
			escaped = false;
			continue;
		}
		if (quote !== null) {
			if (ch === "\\") {
				escaped = true;
			} else if (ch === quote) {
				quote = null;
			}
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			quote = ch;
			continue;
		}
		if (ch === "#") {
			if (/^[ \t]*envguard-allow\b/.test(lineText.slice(i + 1))) {
				return true;
			}
		} else if (
			lineText.startsWith("//", i) &&
			(i === 0 || lineText[i - 1] !== ":")
		) {
			if (/^[ \t]*envguard-allow\b/.test(lineText.slice(i + 2))) {
				return true;
			}
		} else if (lineText.startsWith("<!--", i)) {
			if (/^[ \t]*envguard-allow\b/.test(lineText.slice(i + 4))) {
				return true;
			}
		} else if (lineText.startsWith("/*", i)) {
			if (/^[ \t]*envguard-allow\b/.test(lineText.slice(i + 2))) {
				return true;
			}
		}
	}
	return false;
}

function readQuoted(
	text: string,
	start: number,
): { value: string; next: number } | null {
	const quote = text[start];
	if (quote !== '"' && quote !== "'" && quote !== "`") {
		return null;
	}
	let out = "";
	let escaped = false;
	for (let i = start + 1; i < text.length; i++) {
		const ch = text[i] ?? "";
		if (escaped) {
			out += ch;
			escaped = false;
			continue;
		}
		if (ch === "\\") {
			escaped = true;
			continue;
		}
		if (ch === quote) {
			return { value: out, next: i + 1 };
		}
		out += ch;
	}
	// Unterminated quote: return rest of line
	return { value: text.slice(start + 1), next: text.length };
}

function readUnquotedValue(
	text: string,
	start: number,
	inObject: boolean,
): { value: string; next: number } {
	let end = text.length;
	for (let i = start; i < text.length; i++) {
		const ch = text[i] ?? "";
		if (
			(ch === " " || ch === "\t") &&
			(text[i + 1] === "#" || text.startsWith("//", i + 1))
		) {
			end = i;
			break;
		}
		if (inObject && (ch === "," || ch === "}")) {
			end = i;
			break;
		}
	}
	let val = text.slice(start, end).trimEnd();
	if (!inObject && (val.endsWith(",") || val.endsWith(";"))) {
		val = val.slice(0, -1).trimEnd();
	}
	return { value: val, next: end };
}

/**
 * The name that a left side assigns to: `const apiKey`, `ENV API_KEY`, `- API_KEY`,
 * `config["token"]` and `f(token` all end with it.
 */
function assignedName(left: string): string {
	const name = /([A-Za-z_$][\w$.-]*)["'`\])\s?]*$/.exec(left.slice(-256))?.[1];
	return name ?? (/\s/.test(left) ? "" : left);
}

/** For `: type =` and `:=` at a colon, the position of the `=`; otherwise -1. */
function typedAssignment(text: string, colon: number): number {
	const type = /^:\s*(?:[A-Za-z_][\w.<>[\]|, ]{0,100}?)?\s*=(?=\s*["'`])/.exec(
		text.slice(colon, colon + 256),
	);
	return type === null ? -1 : colon + type[0].length - 1;
}

interface Assignment {
	key: string;
	value: string;
	/** The value is the text of a whole `{…}`, whose parts are listed on their own as well. */
	whole?: boolean;
}

function parseGenericAssignments(lineText: string): Assignment[] {
	let trimmed = lineText.trim();
	if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("//")) {
		return [];
	}
	if (trimmed.startsWith("export ")) {
		trimmed = trimmed.slice(7).trimStart();
	}

	const inObject = trimmed.startsWith("{");
	const results: Assignment[] = [];
	let i = inObject ? 1 : 0;

	while (i < trimmed.length) {
		while (
			i < trimmed.length &&
			(trimmed[i] === " " || trimmed[i] === "\t" || trimmed[i] === ",")
		) {
			i++;
		}
		if (i >= trimmed.length || trimmed[i] === "}" || trimmed[i] === "#") {
			break;
		}
		if (trimmed.startsWith("//", i)) {
			break;
		}

		let key = "";
		const quotedKey = readQuoted(trimmed, i);
		if (quotedKey !== null) {
			key = quotedKey.value;
			i = quotedKey.next;
			while (
				i < trimmed.length &&
				(trimmed[i] === " " || trimmed[i] === "\t")
			) {
				i++;
			}
		} else {
			const eqIdx = trimmed.indexOf("=", i);
			const colonIdx = trimmed.indexOf(":", i);
			const typedIdx =
				inObject || colonIdx <= i ? -1 : typedAssignment(trimmed, colonIdx);
			let sepIdx = -1;
			if (typedIdx !== -1 && (eqIdx === -1 || colonIdx < eqIdx)) {
				key = assignedName(trimmed.slice(i, colonIdx).trim());
				sepIdx = typedIdx;
			} else if (eqIdx > i && (colonIdx === -1 || eqIdx < colonIdx)) {
				sepIdx = eqIdx;
			} else if (colonIdx > i) {
				const afterColon = trimmed[colonIdx + 1];
				if (
					afterColon === " " ||
					afterColon === "\t" ||
					afterColon === '"' ||
					afterColon === "'"
				) {
					sepIdx = colonIdx;
				}
			}
			if (sepIdx <= i) {
				break;
			}
			if (key === "") key = assignedName(trimmed.slice(i, sepIdx).trim());
			i = sepIdx;
		}

		const sep = trimmed[i];
		if (sep !== "=" && sep !== ":") {
			break;
		}
		if (sep === ":") {
			const afterColon = trimmed[i + 1];
			if (
				afterColon !== " " &&
				afterColon !== "\t" &&
				afterColon !== '"' &&
				afterColon !== "'"
			) {
				break;
			}
		}
		i++; // skip '=' or ':'
		while (i < trimmed.length && (trimmed[i] === " " || trimmed[i] === "\t")) {
			i++;
		}

		// `const options = { token: "..." }`: the names inside count.
		if (!inObject && trimmed[i] === "{") {
			// The whole text comes last, for `apiKey={"..."}` and `token: {{ "..." }}`.
			return [
				...parseGenericAssignments(trimmed.slice(i)),
				{
					key: /\s/.test(key) ? "" : key,
					value: trimmed.slice(i),
					whole: true,
				},
			];
		}

		const quotedVal = readQuoted(trimmed, i);
		let value = "";
		if (quotedVal !== null) {
			value = quotedVal.value;
			i = quotedVal.next;
		} else {
			const unquoted = readUnquotedValue(trimmed, i, inObject);
			value = unquoted.value;
			i = unquoted.next;
		}

		if (key !== "" && !/\s/.test(key)) {
			results.push({ key, value });
		}
		if (!inObject) {
			break;
		}
	}

	return results;
}

function isSecretishKey(key: string, secretKeys?: Set<string>): boolean {
	if (secretKeys?.has(key)) {
		return true;
	}
	return SECRET_KEY_RE.test(key);
}

/**
 * Scans an already-parsed .env or .env.example file for secrets.
 */
export function scanParsed(
	parsed: ParsedFile,
	mode: ScanMode,
	_secretKeys?: Set<string>,
): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];

	for (const entry of parsed.entries) {
		if (entry.allow) {
			continue;
		}
		const finding = checkValue(entry.value);
		if (finding === null) {
			continue;
		}
		const code = ruleForFinding(mode, finding.kind);
		const message = formatMessage(
			finding.label,
			parsed.file,
			entry.line,
			entry.key,
		);
		diagnostics.push(
			diag(code, message, {
				key: entry.key,
				file: parsed.file,
				line: entry.line,
			}),
		);
	}

	return diagnostics;
}

function scanUnparsedLines(
	text: string,
	parsed: ParsedFile,
	mode: ScanMode,
): Diagnostic[] {
	const entryLines = new Set<number>();
	for (const entry of parsed.entries) {
		const lineCount =
			entry.quoted !== "none" ? splitLines(entry.value).length : 1;
		for (let offset = 0; offset < lineCount; offset++) {
			entryLines.add(entry.line + offset);
		}
	}

	const diagnostics: Diagnostic[] = [];
	const lines = splitLines(text);
	for (let i = 0; i < lines.length; i++) {
		const lineNum = i + 1;
		if (entryLines.has(lineNum)) {
			continue;
		}
		const lineText = lines[i] ?? "";
		const pattern = matchKnownPattern(lineText);
		if (pattern !== null) {
			const code = ruleForFinding(mode, "pattern");
			const message = formatMessage(pattern.label, parsed.file, lineNum);
			diagnostics.push(
				diag(code, message, {
					file: parsed.file,
					line: lineNum,
				}),
			);
		}
	}

	return diagnostics;
}

function scanGenericText(text: string, opts: ScanOptions): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	const lines = splitLines(text);

	for (let i = 0; i < lines.length; i++) {
		const lineNum = i + 1;
		const lineText = lines[i] ?? "";
		if (hasAllowComment(lineText)) {
			continue;
		}

		// Private key blocks are detected even without an assignment key
		const linePattern = matchKnownPattern(lineText);
		if (linePattern !== null && linePattern.id === "private-key") {
			const message = formatMessage(linePattern.label, opts.file, lineNum);
			diagnostics.push(
				diag("EG020", message, {
					file: opts.file,
					line: lineNum,
				}),
			);
			continue;
		}

		const assignments = parseGenericAssignments(lineText);
		let found = false;
		for (const assignment of assignments) {
			if (
				(found && assignment.whole) ||
				!isSecretishKey(assignment.key, opts.secretKeys)
			) {
				continue;
			}

			const finding = checkValue(assignment.value);
			if (finding === null) {
				continue;
			}
			found = true;

			const code = ruleForFinding("generic", finding.kind);
			const message = formatMessage(
				finding.label,
				opts.file,
				lineNum,
				assignment.key,
			);
			diagnostics.push(
				diag(code, message, {
					key: assignment.key,
					file: opts.file,
					line: lineNum,
				}),
			);
		}
	}

	return diagnostics;
}

/**
 * Scans text for secrets in env, example, or generic mode.
 * Binary files (containing NUL) and files larger than 1 MiB are skipped.
 */
export function scanText(text: string, opts: ScanOptions): Diagnostic[] {
	if (checkSkippable(text) !== null) {
		return [];
	}

	if (opts.mode === "generic") {
		return scanGenericText(text, opts);
	}

	const parsed = parseDotenv(text, opts.file);
	const entryDiagnostics = scanParsed(parsed, opts.mode, opts.secretKeys);
	const rawDiagnostics = scanUnparsedLines(text, parsed, opts.mode);
	return [...entryDiagnostics, ...rawDiagnostics];
}
