import {
	IDENTIFIER_RE,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./model.ts";
import {
	isPlainObject,
	VAR_TYPES,
	validateSchema,
	validateVarSpec,
} from "./validate.ts";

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

	const spec: Record<string, unknown> = {
		type,
		required: !optional,
		secret,
	};
	if (Object.hasOwn(raw, "description")) spec.description = raw.description;
	if (Object.hasOwn(raw, "pattern")) spec.pattern = raw.pattern;
	if (Object.hasOwn(raw, "min")) spec.min = raw.min;
	if (Object.hasOwn(raw, "max")) spec.max = raw.max;
	if (Object.hasOwn(raw, "values")) spec.values = raw.values;
	if (Object.hasOwn(raw, "protocols")) spec.protocols = raw.protocols;
	if (hasDefault) spec.default = raw.default;

	return validateVarSpec(key, spec, path);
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

	return validateSchema(
		{
			vars: outVars,
			options: { strict },
		},
		path,
	);
}
