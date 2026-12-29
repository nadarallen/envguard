import { createHash } from "node:crypto";
import { VERSION } from "../index.ts";
import type { Schema, VarSpec, VarType } from "../schema/model.ts";

function safeJson(value: unknown): string {
	return JSON.stringify(value).replace(
		/[\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
		(ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

function escapeJsDoc(text: string): string {
	return text
		.replaceAll("*/", "*\\/")
		.replaceAll("\r\n", " ")
		.replaceAll("\n", " ")
		.replaceAll("\r", " ")
		.replaceAll("\u2028", " ")
		.replaceAll("\u2029", " ")
		.replace(
			// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters to escape
			/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
			(ch) => {
				const code = ch.charCodeAt(0);
				return code < 0x20 || code === 0x7f
					? `\\x${code.toString(16).padStart(2, "0")}`
					: `\\u${code.toString(16).padStart(4, "0")}`;
			},
		);
}

function tsTypeFor(spec: VarSpec): string {
	switch (spec.type) {
		case "string":
		case "url":
		case "email":
			return "string";
		case "int":
		case "number":
		case "port":
			return "number";
		case "boolean":
			return "boolean";
		case "enum": {
			const values = spec.values ?? [];
			if (values.length === 0) return "string";
			return values.map((v) => safeJson(v)).join(" | ");
		}
		case "json":
			return "unknown";
	}
}

function emitHelpers(
	usedTypes: Set<VarType>,
	needsLen: boolean,
	needsPreview: boolean,
): string[] {
	const lines: string[] = [];

	if (needsPreview) {
		lines.push(
			"function _preview(v: string): string {",
			'\tlet out = "";',
			"\tlet len = 0;",
			"\tfor (const ch of v) {",
			"\t\tconst code = ch.codePointAt(0);",
			'\t\tconst esc = ch === "\\n" ? "\\\\n" : ch === "\\r" ? "\\\\r" : ch === "\\t" ? "\\\\t" : code !== undefined && (code < 0x20 || code === 0x7f) ? "\\\\x" + code.toString(16).padStart(2, "0") : code !== undefined && ((code >= 0x80 && code <= 0x9f) || code === 0x200e || code === 0x200f || (code >= 0x2028 && code <= 0x2029) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) ? "\\\\u" + code.toString(16).padStart(4, "0") : ch;',
			"\t\tfor (const ech of esc) {",
			'\t\t\tif (len >= 40) return out + "…";',
			"\t\t\tout += ech;",
			"\t\t\tlen++;",
			"\t\t}",
			"\t}",
			"\treturn out;",
			"}",
			"",
			"// A long value may be a secret in the wrong variable, so only short ones are shown.",
			"function _got(raw: string): string {",
			'\treturn raw.length > 14 ? "" : " (got " + _preview(raw) + ")";',
			"}",
			"",
		);
	}

	if (needsLen) {
		lines.push(
			"function _len(s: string): number {",
			"\tlet n = 0;",
			"\tfor (const _ of s) n++;",
			"\treturn n;",
			"}",
			"",
		);
	}

	if (usedTypes.has("int")) {
		lines.push(
			"function _int(raw: string): number | null {",
			"\tif (!/^[+-]?\\d+$/.test(raw)) return null;",
			"\tconst n = Number(raw);",
			"\tif (!Number.isSafeInteger(n)) return null;",
			"\treturn n === 0 ? 0 : n;",
			"}",
			"",
		);
	}

	if (usedTypes.has("number")) {
		lines.push(
			"function _num(raw: string): number | null {",
			"\tif (!/^[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?$/.test(raw)) return null;",
			"\tconst n = Number(raw);",
			"\tif (!Number.isFinite(n)) return null;",
			"\treturn n === 0 ? 0 : n;",
			"}",
			"",
		);
	}

	if (usedTypes.has("boolean")) {
		lines.push(
			"function _bool(raw: string): boolean | null {",
			"\tconst l = raw.toLowerCase();",
			'\tif (l === "true" || l === "1" || l === "yes" || l === "on") return true;',
			'\tif (l === "false" || l === "0" || l === "no" || l === "off") return false;',
			"\treturn null;",
			"}",
			"",
		);
	}

	if (usedTypes.has("url")) {
		lines.push(
			"function _url(raw: string, protocols?: readonly string[]): string | null {",
			"\tlet p: URL;",
			"\ttry { p = new URL(raw); } catch { return null; }",
			"\tif (protocols && protocols.length > 0) {",
			'\t\tconst proto = p.protocol.replace(/:$/, "").toLowerCase();',
			"\t\tif (!protocols.some((x) => x.toLowerCase() === proto)) return null;",
			"\t}",
			"\treturn raw;",
			"}",
			"",
		);
	}

	if (usedTypes.has("port")) {
		lines.push(
			"function _port(raw: string): number | null {",
			"\tif (!/^[+-]?\\d+$/.test(raw)) return null;",
			"\tconst n = Number(raw);",
			"\tif (!Number.isInteger(n) || n < 1 || n > 65535) return null;",
			"\treturn n;",
			"}",
			"",
		);
	}

	if (usedTypes.has("email")) {
		lines.push(
			"function _email(raw: string): string | null {",
			'\tconst at = raw.indexOf("@");',
			'\treturn at > 0 && at === raw.lastIndexOf("@") && !/\\s/.test(raw) && raw.slice(at + 2, -1).includes(".") ? raw : null;',
			"}",
			"",
		);
	}

	if (usedTypes.has("enum")) {
		lines.push(
			"function _enum<T extends string>(raw: string, values: readonly T[]): T | null {",
			"\treturn (values as readonly string[]).includes(raw) ? (raw as T) : null;",
			"}",
			"",
		);
	}

	if (usedTypes.has("json")) {
		lines.push(
			"function _json(raw: string): { ok: true; value: unknown } | { ok: false } {",
			"\ttry { return { ok: true, value: JSON.parse(raw) as unknown }; } catch { return { ok: false }; }",
			"}",
			"",
		);
	}

	return lines;
}

function failExpr(key: string, msgExpr: string, secret: boolean): string {
	if (secret) {
		return `errors.push(${safeJson(`${key}: `)} + ${msgExpr});`;
	}
	return `errors.push(${safeJson(`${key}: `)} + ${msgExpr} + _got(raw));`;
}

export function generateAccessor(
	schema: Schema,
	opts?: { header?: boolean },
): string {
	const keys = Object.keys(schema.vars).sort((a, b) =>
		a < b ? -1 : a > b ? 1 : 0,
	);

	const usedTypes = new Set<VarType>();
	let needsLen = false;
	let needsPreview = false;

	for (const key of keys) {
		const spec = schema.vars[key];
		if (!spec) continue;
		usedTypes.add(spec.type);
		if (!spec.secret) {
			needsPreview = true;
		}
		if (
			(spec.min !== undefined || spec.max !== undefined) &&
			spec.type !== "int" &&
			spec.type !== "number" &&
			spec.type !== "port"
		) {
			needsLen = true;
		}
	}

	const bodyLines: string[] = [];

	bodyLines.push("export interface Env {");
	for (const key of keys) {
		const spec = schema.vars[key];
		if (!spec) continue;
		if (spec.description !== undefined) {
			bodyLines.push(`\t/** ${escapeJsDoc(spec.description)} */`);
		}
		const optional = !spec.required && spec.default === undefined;
		const typeStr = optional
			? `${tsTypeFor(spec)} | undefined`
			: tsTypeFor(spec);
		bodyLines.push(`\treadonly ${safeJson(key)}: ${typeStr};`);
	}
	bodyLines.push("}", "");

	bodyLines.push(...emitHelpers(usedTypes, needsLen, needsPreview));

	bodyLines.push(
		"export function loadEnv(source: Record<string, string | undefined> = process.env): Env {",
		"\tconst errors: string[] = [];",
		"\tconst out: Record<string, unknown> = Object.create(null);",
		"",
	);

	for (const key of keys) {
		const spec = schema.vars[key];
		if (!spec) continue;
		const keyLit = safeJson(key);
		const varName = `v_${key.replace(/[^A-Za-z0-9_]/g, "_")}`;

		bodyLines.push(`\t{`);
		bodyLines.push(
			`\t\tconst raw = Object.hasOwn(source, ${keyLit}) ? source[${keyLit}] : undefined;`,
		);
		bodyLines.push(`\t\tif (raw === undefined || raw === "") {`);
		if (spec.default !== undefined) {
			bodyLines.push(`\t\t\tout[${keyLit}] = ${safeJson(spec.default)};`);
		} else if (spec.required) {
			bodyLines.push(
				`\t\t\terrors.push(${safeJson(`${key}: missing required variable`)});`,
			);
		} else {
			bodyLines.push(`\t\t\tout[${keyLit}] = undefined;`);
		}
		bodyLines.push(`\t\t} else {`);

		let coercedVar = "raw";
		if (spec.type === "int") {
			bodyLines.push(`\t\t\tconst ${varName} = _int(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected an integer"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "number") {
			bodyLines.push(`\t\t\tconst ${varName} = _num(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected a finite number"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "boolean") {
			bodyLines.push(`\t\t\tconst ${varName} = _bool(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected a boolean (true/false/1/0/yes/no/on/off)"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "url") {
			const protos =
				spec.protocols && spec.protocols.length > 0
					? `, ${safeJson(spec.protocols)}`
					: "";
			bodyLines.push(`\t\t\tconst ${varName} = _url(raw${protos});`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected a valid URL"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "port") {
			bodyLines.push(`\t\t\tconst ${varName} = _port(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected a port between 1 and 65535"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "email") {
			bodyLines.push(`\t\t\tconst ${varName} = _email(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson("expected a valid email address"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "enum") {
			const vals = safeJson(spec.values ?? []);
			bodyLines.push(`\t\t\tconst ${varName} = _enum(raw, ${vals} as const);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, safeJson(`expected one of: ${(spec.values ?? []).join(", ")}`), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "json") {
			bodyLines.push(`\t\t\tconst ${varName} = _json(raw);`);
			bodyLines.push(
				`\t\t\tif (!${varName}.ok) {`,
				`\t\t\t\t${failExpr(key, safeJson("expected valid JSON"), spec.secret)}`,
				`\t\t\t} else {`,
			);
			if (spec.pattern !== undefined) {
				bodyLines.push(
					`\t\t\t\tif (!new RegExp("^(?:" + ${safeJson(spec.pattern)} + ")$").test(raw)) {`,
					`\t\t\t\t\t${failExpr(key, safeJson(`value does not match pattern /${spec.pattern}/`), spec.secret)}`,
					`\t\t\t\t}`,
				);
			}
			if (spec.min !== undefined) {
				bodyLines.push(
					`\t\t\t\tif (_len(raw) < ${spec.min}) { ${failExpr(key, safeJson(`length must be >= ${spec.min}`), spec.secret)} }`,
				);
			}
			if (spec.max !== undefined) {
				bodyLines.push(
					`\t\t\t\tif (_len(raw) > ${spec.max}) { ${failExpr(key, safeJson(`length must be <= ${spec.max}`), spec.secret)} }`,
				);
			}
			bodyLines.push(`\t\t\t\tout[${keyLit}] = ${varName}.value;`);
			bodyLines.push(`\t\t\t}`);
			bodyLines.push(`\t\t}`);
			bodyLines.push(`\t}`);
			continue;
		}

		const hasExtraChecks =
			spec.pattern !== undefined ||
			spec.min !== undefined ||
			spec.max !== undefined;

		if (hasExtraChecks) {
			const okCond = spec.type === "string" ? "true" : `${varName} !== null`;
			bodyLines.push(`\t\t\tif (${okCond}) {`);
			if (spec.pattern !== undefined) {
				bodyLines.push(
					`\t\t\t\tif (!new RegExp("^(?:" + ${safeJson(spec.pattern)} + ")$").test(raw)) {`,
					`\t\t\t\t\t${failExpr(key, safeJson(`value does not match pattern /${spec.pattern}/`), spec.secret)}`,
					`\t\t\t\t}`,
				);
			}
			if (spec.min !== undefined || spec.max !== undefined) {
				const isNumeric =
					spec.type === "int" || spec.type === "number" || spec.type === "port";
				const measureExpr = isNumeric ? coercedVar : "_len(raw)";
				if (spec.min !== undefined) {
					const msg = isNumeric
						? `must be >= ${spec.min}`
						: `length must be >= ${spec.min}`;
					bodyLines.push(
						`\t\t\t\tif (${measureExpr} < ${spec.min}) { ${failExpr(key, safeJson(msg), spec.secret)} }`,
					);
				}
				if (spec.max !== undefined) {
					const msg = isNumeric
						? `must be <= ${spec.max}`
						: `length must be <= ${spec.max}`;
					bodyLines.push(
						`\t\t\t\tif (${measureExpr} > ${spec.max}) { ${failExpr(key, safeJson(msg), spec.secret)} }`,
					);
				}
			}
			bodyLines.push(`\t\t\t}`);
		}

		bodyLines.push(`\t\t\tout[${keyLit}] = ${coercedVar};`);
		bodyLines.push(`\t\t}`);
		bodyLines.push(`\t}`);
	}

	bodyLines.push(
		"",
		"\tif (errors.length > 0) {",
		'\t\tthrow new Error("Invalid environment:\\n" + errors.map((e) => "  - " + e).join("\\n"));',
		"\t}",
		"\treturn Object.freeze(out) as unknown as Env;",
		"}",
		"",
		"export const env: Env = loadEnv();",
		"",
	);

	const body = bodyLines.join("\n");
	if (opts?.header === false) {
		return body;
	}
	const hash = createHash("sha256").update(body).digest("hex").slice(0, 12);
	const header = `// Generated by envguard ${VERSION} — do not edit. hash:${hash}\n`;
	return `${header}${body}`;
}
