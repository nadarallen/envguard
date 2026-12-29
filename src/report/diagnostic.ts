export type Severity = "error" | "warning";

export type RuleCode =
	| "EG001"
	| "EG002"
	| "EG003"
	| "EG004"
	| "EG005"
	| "EG006"
	| "EG010"
	| "EG011"
	| "EG012"
	| "EG020"
	| "EG021"
	| "EG022"
	| "EG023";

export interface Diagnostic {
	code: RuleCode;
	severity: Severity;
	message: string;
	key?: string;
	file?: string;
	line?: number;
	column?: number;
	hint?: string;
}

export const RULES: Record<RuleCode, { name: string; severity: Severity }> = {
	EG001: { name: "missing-var", severity: "error" },
	EG002: { name: "extra-var", severity: "warning" },
	EG003: { name: "invalid-value", severity: "error" },
	EG004: { name: "empty-value", severity: "error" },
	EG005: { name: "duplicate-key", severity: "warning" },
	EG006: { name: "parse-error", severity: "error" },
	EG010: { name: "example-missing-key", severity: "warning" },
	EG011: { name: "example-unknown-key", severity: "warning" },
	EG012: { name: "env-undocumented-key", severity: "warning" },
	EG020: { name: "secret-known-pattern", severity: "error" },
	EG021: { name: "secret-high-entropy", severity: "warning" },
	EG022: { name: "env-file-tracked", severity: "error" },
	EG023: { name: "secret-in-example", severity: "error" },
};

export type DiagnosticExtra = Partial<Omit<Diagnostic, "code" | "message">>;

export function diag(
	code: RuleCode,
	message: string,
	extra?: DiagnosticExtra,
): Diagnostic {
	const result: Diagnostic = {
		code,
		severity: extra?.severity ?? RULES[code].severity,
		message,
	};
	if (extra?.key !== undefined) result.key = extra.key;
	if (extra?.file !== undefined) result.file = extra.file;
	if (extra?.line !== undefined) result.line = extra.line;
	if (extra?.column !== undefined) result.column = extra.column;
	if (extra?.hint !== undefined) result.hint = extra.hint;
	return result;
}

function compareStrings(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareOptionalStrings(
	a: string | undefined,
	b: string | undefined,
): number {
	if (a === undefined && b === undefined) return 0;
	if (a === undefined) return 1;
	if (b === undefined) return -1;
	return compareStrings(a, b);
}

function compareOptionalNumbers(
	a: number | undefined,
	b: number | undefined,
): number {
	if (a === undefined && b === undefined) return 0;
	if (a === undefined) return 1;
	if (b === undefined) return -1;
	return a - b;
}

export function sortDiagnostics(
	diagnostics: readonly Diagnostic[],
): Diagnostic[] {
	return diagnostics.slice().sort((a, b) => {
		const byFile = compareOptionalStrings(a.file, b.file);
		if (byFile !== 0) return byFile;
		const byLine = compareOptionalNumbers(a.line, b.line);
		if (byLine !== 0) return byLine;
		const byCol = compareOptionalNumbers(a.column, b.column);
		if (byCol !== 0) return byCol;
		return compareStrings(a.code, b.code);
	});
}

export function summarize(diagnostics: readonly Diagnostic[]): {
	errors: number;
	warnings: number;
} {
	let errors = 0;
	let warnings = 0;
	for (const d of diagnostics) {
		if (d.severity === "error") {
			errors++;
		} else {
			warnings++;
		}
	}
	return { errors, warnings };
}
