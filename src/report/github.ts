import { type Diagnostic, RULES } from "./diagnostic.ts";
import { sanitizeText } from "./sanitize.ts";

function escapeMessage(value: string): string {
	return sanitizeText(value, { preserveNewlines: true })
		.replace(/%/g, "%25")
		.replace(/\r/g, "%0D")
		.replace(/\n/g, "%0A");
}

function escapeProperty(value: string): string {
	return escapeMessage(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

export function formatGithub(diagnostics: readonly Diagnostic[]): string {
	if (diagnostics.length === 0) {
		return "";
	}
	const lines: string[] = [];
	for (const d of diagnostics) {
		const msg = escapeMessage(d.message);
		if (d.file === undefined) {
			lines.push(`::${d.severity}::${msg}`);
			continue;
		}
		const props: string[] = [`file=${escapeProperty(d.file)}`];
		if (d.line !== undefined) {
			props.push(`line=${d.line}`);
		}
		if (d.column !== undefined) {
			props.push(`col=${d.column}`);
		}
		const title = `${d.code} ${RULES[d.code].name}`;
		props.push(`title=${escapeProperty(title)}`);
		lines.push(`::${d.severity} ${props.join(",")}::${msg}`);
	}
	return `${lines.join("\n")}\n`;
}
