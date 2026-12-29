import { createHash } from "node:crypto";
import { VERSION } from "../index.ts";
import type { Schema, VarSpec, VarType } from "../schema/model.ts";

function escapeJsDoc(text: string): string {
	return text
		.replaceAll("*/", "*\\/")
		.replaceAll("\r\n", " ")
		.replaceAll("\n", " ")
		.replaceAll("\r", " ")
		.replaceAll("\u2028", " ")
		.replaceAll("\u2029", " ");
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
			return values.map((v) => JSON.stringify(v)).join(" | ");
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
			'\t\tconst esc = ch === "\\n" ? "\\\\n" : ch === "\\r" ? "\\\\r" : ch === "\\t" ? "\\\\t" : ch;',
			"\t\tfor (const ech of esc) {",
			"\t\t\tif (len >= 40) return `${out}…`;",
			"\t\t\tout += ech;",
			"\t\t\tlen++;",
			"\t\t}",
			"\t}",
			"\treturn out;",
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
			"\treturn /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(raw) ? raw : null;",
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
		return `errors.push(${JSON.stringify(`${key}: `)} + ${msgExpr});`;
	}
	return `errors.push(${JSON.stringify(`${key}: `)} + ${msgExpr} + " (got " + _preview(raw) + ")");`;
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
		bodyLines.push(`\treadonly ${JSON.stringify(key)}: ${typeStr};`);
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
		const keyLit = JSON.stringify(key);
		const varName = `v_${key.replace(/[^A-Za-z0-9_]/g, "_")}`;

		bodyLines.push(`\t{`);
		bodyLines.push(
			`\t\tconst raw = Object.hasOwn(source, ${keyLit}) ? source[${keyLit}] : undefined;`,
		);
		bodyLines.push(`\t\tif (raw === undefined || raw === "") {`);
		if (spec.default !== undefined) {
			bodyLines.push(`\t\t\tout[${keyLit}] = ${JSON.stringify(spec.default)};`);
		} else if (spec.required) {
			bodyLines.push(
				`\t\t\terrors.push(${JSON.stringify(`${key}: missing required variable`)});`,
			);
		} else {
			bodyLines.push(`\t\t\tout[${keyLit}] = undefined;`);
		}
		bodyLines.push(`\t\t} else {`);

		let coercedVar = "raw";
		if (spec.type === "int") {
			bodyLines.push(`\t\t\tconst ${varName} = _int(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected an integer"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "number") {
			bodyLines.push(`\t\t\tconst ${varName} = _num(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected a finite number"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "boolean") {
			bodyLines.push(`\t\t\tconst ${varName} = _bool(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected a boolean (true/false/1/0/yes/no/on/off)"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "url") {
			const protos =
				spec.protocols && spec.protocols.length > 0
					? `, ${JSON.stringify(spec.protocols)}`
					: "";
			bodyLines.push(`\t\t\tconst ${varName} = _url(raw${protos});`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected a valid URL"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "port") {
			bodyLines.push(`\t\t\tconst ${varName} = _port(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected a port between 1 and 65535"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "email") {
			bodyLines.push(`\t\t\tconst ${varName} = _email(raw);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify("expected a valid email address"), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "enum") {
			const vals = JSON.stringify(spec.values ?? []);
			bodyLines.push(`\t\t\tconst ${varName} = _enum(raw, ${vals} as const);`);
			bodyLines.push(
				`\t\t\tif (${varName} === null) { ${failExpr(key, JSON.stringify(`expected one of: ${(spec.values ?? []).join(", ")}`), spec.secret)} }`,
			);
			coercedVar = varName;
		} else if (spec.type === "json") {
			bodyLines.push(`\t\t\tconst ${varName} = _json(raw);`);
			bodyLines.push(
				`\t\t\tif (!${varName}.ok) { ${failExpr(key, JSON.stringify("expected valid JSON"), spec.secret)} }`,
			);
			coercedVar = `${varName}.value`;
		}

		const hasExtraChecks =
			spec.pattern !== undefined ||
			spec.min !== undefined ||
			spec.max !== undefined;

		if (hasExtraChecks) {
			const okCond =
				spec.type === "string"
					? "true"
					: spec.type === "json"
						? `${varName}.ok`
						: `${varName} !== null`;
			bodyLines.push(`\t\t\tif (${okCond}) {`);
			if (spec.pattern !== undefined) {
				bodyLines.push(
					`\t\t\t\tif (!new RegExp("^(?:" + ${JSON.stringify(spec.pattern)} + ")$").test(raw)) {`,
					`\t\t\t\t\t${failExpr(key, JSON.stringify(`value does not match pattern /${spec.pattern}/`), spec.secret)}`,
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
						`\t\t\t\tif (${measureExpr} < ${spec.min}) { ${failExpr(key, JSON.stringify(msg), spec.secret)} }`,
					);
				}
				if (spec.max !== undefined) {
					const msg = isNumeric
						? `must be <= ${spec.max}`
						: `length must be <= ${spec.max}`;
					bodyLines.push(
						`\t\t\t\tif (${measureExpr} > ${spec.max}) { ${failExpr(key, JSON.stringify(msg), spec.secret)} }`,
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
