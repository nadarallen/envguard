import { type Diagnostic, sortDiagnostics, summarize } from "./diagnostic.ts";
import { sanitizeText } from "./sanitize.ts";

export interface TextFormatOptions {
	color?: boolean;
	/** Warnings that are left out of the list but still counted. */
	hiddenWarnings?: number;
}

const ANSI = {
	reset: "\x1b[0m",
	bold: "\x1b[1m",
	dim: "\x1b[2m",
	red: "\x1b[31m",
	green: "\x1b[32m",
	yellow: "\x1b[33m",
} as const;

function style(text: string, code: string, color: boolean): string {
	return color ? `${code}${text}${ANSI.reset}` : text;
}

function formatPosition(d: Diagnostic): string {
	if (d.line === undefined) return "-";
	if (d.column === undefined) return String(d.line);
	return `${d.line}:${d.column}`;
}

function plural(count: number, word: string): string {
	return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function formatText(
	diagnostics: readonly Diagnostic[],
	options: TextFormatOptions = {},
): string {
	const color = options.color === true;
	const hidden = options.hiddenWarnings ?? 0;
	if (diagnostics.length === 0 && hidden === 0) {
		return `${style("✔ No problems found", ANSI.green, color)}\n`;
	}

	const sorted = sortDiagnostics(diagnostics);
	const groups = new Map<string, Diagnostic[]>();
	for (const d of sorted) {
		const heading = d.file !== undefined ? sanitizeText(d.file) : "(general)";
		let list = groups.get(heading);
		if (list === undefined) {
			list = [];
			groups.set(heading, list);
		}
		list.push(d);
	}

	let posWidth = 1;
	let keyWidth = 0;
	for (const d of sorted) {
		const posLen = formatPosition(d).length;
		if (posLen > posWidth) posWidth = posLen;
		if (d.key !== undefined) {
			const keyLen = sanitizeText(d.key).length;
			if (keyLen > keyWidth) keyWidth = keyLen;
		}
	}

	const sections: string[] = [];
	for (const [heading, items] of groups) {
		const lines: string[] = [style(heading, ANSI.bold, color)];
		for (const d of items) {
			const pos = formatPosition(d).padEnd(posWidth);
			const sevLabel = d.severity === "error" ? "✖ error  " : "⚠ warning";
			const sevStyled = style(
				sevLabel,
				d.severity === "error" ? ANSI.red : ANSI.yellow,
				color,
			);
			const keyText =
				d.key !== undefined
					? sanitizeText(d.key).padEnd(keyWidth)
					: "".padEnd(keyWidth);
			const parts = [`  ${style(pos, ANSI.dim, color)}`, sevStyled, d.code];
			if (keyWidth > 0) {
				parts.push(keyText);
			}
			parts.push(sanitizeText(d.message));
			lines.push(parts.join("  "));
			if (d.hint !== undefined) {
				lines.push(
					`    ${style(`hint: ${sanitizeText(d.hint)}`, ANSI.dim, color)}`,
				);
			}
		}
		sections.push(lines.join("\n"));
	}

	const counts = summarize(sorted);
	const errors = counts.errors;
	const warnings = counts.warnings + hidden;
	const summarySymbol = errors > 0 ? "✖" : "⚠";
	const summaryColor = errors > 0 ? ANSI.red : ANSI.yellow;
	const summaryText = `${summarySymbol} ${plural(errors, "error")}, ${plural(warnings, "warning")}`;

	return `${[...sections, style(summaryText, summaryColor, color)].join("\n\n")}\n`;
}
