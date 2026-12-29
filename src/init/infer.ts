import type { ParsedFile } from "../parse/dotenv.ts";
import {
	IDENTIFIER_RE,
	type Schema,
	type VarSpec,
	type VarType,
} from "../schema/model.ts";

const SECRET_NAME_RE =
	/(SECRET|TOKEN|KEY|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API)/i;

const INT_RE = /^-?(?:0|[1-9]\d*)$/;

function inferType(key: string, rawValue: string): VarType {
	const trimmed = rawValue.trim();

	if (INT_RE.test(trimmed)) {
		const n = Number(trimmed);
		if (Number.isSafeInteger(n)) {
			if ((key === "PORT" || key.endsWith("_PORT")) && n >= 1 && n <= 65535) {
				return "port";
			}
			return "int";
		}
	}

	const lower = trimmed.toLowerCase();
	if (lower === "true" || lower === "false") {
		return "boolean";
	}

	if (trimmed.includes("://")) {
		try {
			new URL(trimmed);
			return "url";
		} catch {
			// Not a valid URL; fall through to string
		}
	}

	return "string";
}

function extractDescriptions(rawText: string): Map<number, string> {
	const descriptions = new Map<number, string>();
	const lines = rawText.split(/\r?\n/);

	for (let i = 1; i < lines.length; i++) {
		const prev = lines[i - 1]?.trim() ?? "";
		if (prev.startsWith("#")) {
			const cleaned = prev.replace(/^#+\s*/, "").trim();
			if (cleaned.length > 0) {
				descriptions.set(i + 1, cleaned);
			}
		}
	}

	return descriptions;
}

/**
 * Infers a starter Schema from a parsed .env.example file.
 */
export function inferSchema(parsed: ParsedFile, rawText?: string): Schema {
	const vars: Record<string, VarSpec> = Object.create(null);
	const descriptions =
		rawText !== undefined
			? extractDescriptions(rawText)
			: new Map<number, string>();

	for (const entry of parsed.entries) {
		if (!IDENTIFIER_RE.test(entry.key)) {
			continue;
		}

		const type = inferType(entry.key, entry.value);
		const secret = SECRET_NAME_RE.test(entry.key);
		const description = descriptions.get(entry.line);

		const spec: VarSpec = {
			type,
			required: true,
			secret,
			...(description !== undefined ? { description } : {}),
		};

		Object.defineProperty(vars, entry.key, {
			value: spec,
			enumerable: true,
			writable: true,
			configurable: true,
		});
	}

	return {
		vars,
		options: { strict: false },
	};
}

/**
 * Renders a Schema as a JSON string compatible with `compileJsonSchema`.
 */
export function renderSchemaJson(schema: Schema): string {
	const vars: Record<string, Record<string, unknown>> = Object.create(null);

	for (const [key, spec] of Object.entries(schema.vars)) {
		const entry: Record<string, unknown> = {
			type: spec.type,
		};
		if (!spec.required && spec.default === undefined) {
			entry.optional = true;
		}
		if (spec.default !== undefined) {
			entry.default = spec.default;
		}
		if (spec.secret) {
			entry.secret = true;
		}
		if (spec.description !== undefined) {
			entry.description = spec.description;
		}
		if (spec.min !== undefined) {
			entry.min = spec.min;
		}
		if (spec.max !== undefined) {
			entry.max = spec.max;
		}
		if (spec.pattern !== undefined) {
			entry.pattern = spec.pattern;
		}
		if (spec.values !== undefined) {
			entry.values = [...spec.values];
		}
		if (spec.protocols !== undefined) {
			entry.protocols = [...spec.protocols];
		}
		Object.defineProperty(vars, key, {
			value: entry,
			enumerable: true,
			writable: true,
			configurable: true,
		});
	}

	const doc = {
		strict: schema.options.strict,
		vars,
	};

	return `${JSON.stringify(doc, null, "\t")}\n`;
}

function renderBuilderExpr(spec: VarSpec): string {
	let expr: string;
	switch (spec.type) {
		case "enum":
			expr = `e.enum(${JSON.stringify(spec.values ?? [])})`;
			break;
		case "url":
			expr =
				spec.protocols !== undefined
					? `e.url({ protocols: ${JSON.stringify(spec.protocols)} })`
					: "e.url()";
			break;
		default:
			expr = `e.${spec.type}()`;
			break;
	}

	if (spec.secret) {
		expr += ".secret()";
	}
	if (!spec.required && spec.default === undefined) {
		expr += ".optional()";
	}
	if (spec.default !== undefined) {
		expr += `.default(${JSON.stringify(spec.default)})`;
	}
	if (spec.min !== undefined) {
		expr += `.min(${spec.min})`;
	}
	if (spec.max !== undefined) {
		expr += `.max(${spec.max})`;
	}
	if (spec.pattern !== undefined) {
		expr += `.pattern(${JSON.stringify(spec.pattern)})`;
	}
	if (spec.description !== undefined) {
		expr += `.description(${JSON.stringify(spec.description)})`;
	}

	return expr;
}

/**
 * Renders a Schema as a TypeScript `env.schema.ts` module.
 */
export function renderSchemaTs(schema: Schema): string {
	const lines: string[] = [
		'import { defineSchema, e } from "envguard";',
		"",
		"export default defineSchema({",
	];

	if (schema.options.strict) {
		lines.push("\tstrict: true,");
	}

	lines.push("\tvars: {");
	for (const [key, spec] of Object.entries(schema.vars)) {
		lines.push(`\t\t${key}: ${renderBuilderExpr(spec)},`);
	}
	lines.push("\t},");
	lines.push("});");
	lines.push("");

	return lines.join("\n");
}
