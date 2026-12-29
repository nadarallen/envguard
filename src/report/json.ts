import { type Diagnostic, summarize } from "./diagnostic.ts";

export interface JsonReport {
	version: 1;
	summary: {
		errors: number;
		warnings: number;
	};
	diagnostics: readonly Diagnostic[];
}

export function formatJson(diagnostics: readonly Diagnostic[]): string {
	const envelope: JsonReport = {
		version: 1,
		summary: summarize(diagnostics),
		diagnostics,
	};
	return `${JSON.stringify(envelope, null, 2)}\n`;
}
