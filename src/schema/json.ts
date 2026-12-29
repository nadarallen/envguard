import { assertDefault, NO_RANGE_TYPES, PATTERN_TYPES } from "./builders.ts";
import {
	IDENTIFIER_RE,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./model.ts";

const VAR_TYPES = new Set<VarType>([
	"string",
	"int",
	"number",
	"boolean",
	"url",
	"port",
	"email",
	"enum",
	"json",
]);

const TOP_LEVEL_KEYS = new Set(["strict", "vars", "$schema"]);
const VAR_SPEC_KEYS = new Set([
	"type",
	"optional",
	"default",
	"secret",
	"description",
	"pattern",
	"min",
	"max",
	"values",
	"protocols",
]);

function escapePointerSegment(segment: string): string {
	return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function pointer(...segments: string[]): string {
	if (segments.length === 0) return "/";
	return `/${segments.map(escapePointerSegment).join("/")}`;
}

function fail(ptr: string, reason: string, path?: string): never {
	const prefix = path !== undefined ? `${path}: ` : "";
	throw new SchemaError(`${prefix}${ptr}: ${reason}`, path);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkUnknownKeys(
	obj: Record<string, unknown>,
	allowed: Set<string>,
	baseSegments: string[],
	path?: string,
): void {
	const allowedList = [...allowed].join(", ");
	for (const key of Object.keys(obj)) {
		if (!allowed.has(key)) {
			fail(
				pointer(...baseSegments, key),
				`unknown property "${key}" (allowed: ${allowedList})`,
				path,
			);
		}
	}
}

function compileVarSpec(key: string, raw: unknown, path?: string): VarSpec {
	const base = ["vars", key];
	if (!isPlainObject(raw)) {
		fail(pointer(...base), "expected an object", path);
	}

	checkUnknownKeys(raw, VAR_SPEC_KEYS, base, path);

	const rawType = raw.type;
	if (typeof rawType !== "string" || !VAR_TYPES.has(rawType as VarType)) {
		fail(
			pointer(...base, "type"),
			`invalid or missing type (expected one of: ${[...VAR_TYPES].join(", ")})`,
			path,
		);
	}
	const type = rawType as VarType;

	let optional = false;
	if (Object.hasOwn(raw, "optional")) {
		if (typeof raw.optional !== "boolean") {
			fail(pointer(...base, "optional"), "expected boolean", path);
		}
		optional = raw.optional;
	}

	let secret = false;
	if (Object.hasOwn(raw, "secret")) {
		if (typeof raw.secret !== "boolean") {
			fail(pointer(...base, "secret"), "expected boolean", path);
		}
		secret = raw.secret;
	}

	const hasDefault = Object.hasOwn(raw, "default") && raw.default !== undefined;
	if (optional && hasDefault) {
		fail(
			pointer(...base, "optional"),
			"cannot set both optional: true and default",
			path,
		);
	}

	const spec: VarSpec = {
		type,
		required: !optional,
		secret,
	};

	if (Object.hasOwn(raw, "description")) {
		if (typeof raw.description !== "string") {
			fail(pointer(...base, "description"), "expected string", path);
		}
		spec.description = raw.description;
	}

	if (Object.hasOwn(raw, "pattern")) {
		if (!PATTERN_TYPES.has(type)) {
			fail(
				pointer(...base, "pattern"),
				`pattern is not supported on type "${type}"`,
				path,
			);
		}
		if (typeof raw.pattern !== "string") {
			fail(pointer(...base, "pattern"), "expected string", path);
		}
		try {
			new RegExp(raw.pattern);
		} catch {
			fail(pointer(...base, "pattern"), "invalid regular expression", path);
		}
		spec.pattern = raw.pattern;
	}

	if (Object.hasOwn(raw, "min")) {
		if (NO_RANGE_TYPES.has(type)) {
			fail(
				pointer(...base, "min"),
				`min is not supported on type "${type}"`,
				path,
			);
		}
		if (typeof raw.min !== "number" || !Number.isFinite(raw.min)) {
			fail(pointer(...base, "min"), "expected finite number", path);
		}
		spec.min = raw.min;
	}

	if (Object.hasOwn(raw, "max")) {
		if (NO_RANGE_TYPES.has(type)) {
			fail(
				pointer(...base, "max"),
				`max is not supported on type "${type}"`,
				path,
			);
		}
		if (typeof raw.max !== "number" || !Number.isFinite(raw.max)) {
			fail(pointer(...base, "max"), "expected finite number", path);
		}
		spec.max = raw.max;
	}

	if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
		fail(
			pointer(...base, "min"),
			`min (${spec.min}) cannot be greater than max (${spec.max})`,
			path,
		);
	}

	if (type === "enum") {
		if (!Object.hasOwn(raw, "values") || !Array.isArray(raw.values)) {
			fail(
				pointer(...base, "values"),
				"enum requires a non-empty array of values",
				path,
			);
		}
		if (raw.values.length === 0) {
			fail(pointer(...base, "values"), "enum values must not be empty", path);
		}
		for (let i = 0; i < raw.values.length; i++) {
			if (typeof raw.values[i] !== "string") {
				fail(pointer(...base, "values", String(i)), "expected string", path);
			}
		}
		const values = raw.values as string[];
		if (new Set(values).size !== values.length) {
			fail(pointer(...base, "values"), "enum values must be unique", path);
		}
		spec.values = [...values];
	} else if (Object.hasOwn(raw, "values")) {
		fail(
			pointer(...base, "values"),
			`values is only allowed on type "enum"`,
			path,
		);
	}

	if (Object.hasOwn(raw, "protocols")) {
		if (type !== "url") {
			fail(
				pointer(...base, "protocols"),
				`protocols is only allowed on type "url"`,
				path,
			);
		}
		if (!Array.isArray(raw.protocols) || raw.protocols.length === 0) {
			fail(
				pointer(...base, "protocols"),
				"protocols must be a non-empty array of strings",
				path,
			);
		}
		const protocols: string[] = [];
		for (let i = 0; i < raw.protocols.length; i++) {
			const item = raw.protocols[i];
			if (typeof item !== "string") {
				fail(pointer(...base, "protocols", String(i)), "expected string", path);
			}
			protocols.push(item.replace(/:$/, "").toLowerCase());
		}
		spec.protocols = protocols;
	}

	if (hasDefault) {
		let def = raw.default;
		if (
			(type === "int" || type === "number" || type === "port") &&
			typeof def === "string" &&
			def.trim() !== ""
		) {
			const parsed = Number(def);
			if (Number.isFinite(parsed)) {
				def = parsed;
			}
		}
		if (
			typeof def !== "string" &&
			typeof def !== "number" &&
			typeof def !== "boolean"
		) {
			fail(
				pointer(...base, "default"),
				"default must be a string, number, or boolean",
				path,
			);
		}
		spec.default = def;
		try {
			assertDefault(key, spec);
		} catch (err) {
			if (err instanceof SchemaError) {
				fail(pointer(...base, "default"), err.message, path);
			}
			throw err;
		}
	}

	return spec;
}

/**
 * Compile a plain JSON-decoded schema document into a validated Schema.
 */
export function compileJsonSchema(doc: unknown, path?: string): Schema {
	if (!isPlainObject(doc)) {
		fail(pointer(), "schema root must be an object", path);
	}

	checkUnknownKeys(doc, TOP_LEVEL_KEYS, [], path);

	let strict = false;
	if (Object.hasOwn(doc, "strict")) {
		if (typeof doc.strict !== "boolean") {
			fail(pointer("strict"), "expected boolean", path);
		}
		strict = doc.strict;
	}

	if (!Object.hasOwn(doc, "vars") || !isPlainObject(doc.vars)) {
		fail(pointer("vars"), "missing or invalid vars object", path);
	}

	const outVars = Object.create(null) as Record<string, VarSpec>;
	for (const key of Object.keys(doc.vars)) {
		if (key === "__proto__" || !IDENTIFIER_RE.test(key)) {
			fail(pointer("vars", key), `invalid variable name "${key}"`, path);
		}
		outVars[key] = compileVarSpec(key, doc.vars[key], path);
	}

	return {
		vars: outVars,
		options: { strict },
	};
}
