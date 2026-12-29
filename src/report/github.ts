import { type Diagnostic, RULES } from "./diagnostic.ts";

function escapeControlChars(value: string): string {
	let out = "";
	for (const ch of value) {
		const code = ch.codePointAt(0);
		if (
			code !== undefined &&
			((code < 0x20 && ch !== "\r" && ch !== "\n") || code === 0x7f)
		) {
			out += `\\x${code.toString(16).padStart(2, "0")}`;
		} else {
			out += ch;
		}
	}
	return out;
}

function escapeMessage(value: string): string {
	return escapeControlChars(value)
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
