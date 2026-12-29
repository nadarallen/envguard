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

function stripQuotesAndTrailing(raw: string): string {
	let s = raw.trim();
	if (s.endsWith(",") || s.endsWith(";")) {
		s = s.slice(0, -1).trimEnd();
	}
	if (s.length >= 2) {
		const first = s[0];
		const last = s[s.length - 1];
		if (
			(first === '"' && last === '"') ||
			(first === "'" && last === "'") ||
			(first === "`" && last === "`")
		) {
			s = s.slice(1, -1);
		}
	}
	return s;
}

function parseGenericAssignment(
	lineText: string,
): { key: string; value: string } | null {
	let trimmed = lineText.trim();
	if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("//")) {
		return null;
	}
	if (trimmed.startsWith("export ")) {
		trimmed = trimmed.slice(7).trimStart();
	}

	// Match KEY=value or key: value or "key": "value"
	const eqIdx = trimmed.indexOf("=");
	const colonIdx = trimmed.indexOf(":");

	let sepIdx = -1;
	if (eqIdx > 0 && (colonIdx === -1 || eqIdx < colonIdx)) {
		sepIdx = eqIdx;
	} else if (colonIdx > 0) {
		// Require whitespace or quote after ':' for yaml/json style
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

	if (sepIdx <= 0) {
		return null;
	}

	const rawKey = trimmed.slice(0, sepIdx).trim();
	const key = stripQuotesAndTrailing(rawKey);
	if (key === "" || /\s/.test(key)) {
		return null;
	}

	const rawValue = trimmed.slice(sepIdx + 1);
	const value = stripQuotesAndTrailing(rawValue);
	return { key, value };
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
		entryLines.add(entry.line);
	}

	const diagnostics: Diagnostic[] = [];
	const lines = text.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		const lineNum = i + 1;
		if (entryLines.has(lineNum)) {
			continue;
		}
		const lineText = lines[i] ?? "";
		if (lineText.includes("envguard-allow")) {
			continue;
		}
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
	const lines = text.split(/\r?\n/);

	for (let i = 0; i < lines.length; i++) {
		const lineNum = i + 1;
		const lineText = lines[i] ?? "";
		if (lineText.includes("envguard-allow")) {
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

		const assignment = parseGenericAssignment(lineText);
		if (assignment === null) {
			continue;
		}
		if (!isSecretishKey(assignment.key, opts.secretKeys)) {
			continue;
		}

		const finding = checkValue(assignment.value);
		if (finding === null) {
			continue;
		}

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
