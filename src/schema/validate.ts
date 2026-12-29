import {
	IDENTIFIER_RE,
	type JsonValue,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./model.ts";

export const VAR_TYPES = new Set<VarType>([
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

export const PATTERN_TYPES = new Set<VarType>(["string", "url", "email"]);
export const LENGTH_TYPES = new Set<VarType>(["string", "url", "email"]);
export const NO_RANGE_TYPES = new Set<VarType>(["boolean", "enum", "json"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const COMPILED_TOP_KEYS = new Set(["vars", "options"]);
const COMPILED_OPT_KEYS = new Set(["strict"]);
const COMPILED_VAR_KEYS = new Set([
	"type",
	"required",
	"default",
	"secret",
	"description",
	"pattern",
	"min",
	"max",
	"values",
	"protocols",
]);

function escapePointer(segment: string): string {
	return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function fail(message: string, path?: string): never {
	const text = path !== undefined ? `${path}: ${message}` : message;
	throw new SchemaError(text, path);
}

export function isPlainObject(
	value: unknown,
): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function assertNoAccessors(
	obj: Record<string, unknown>,
	context: string,
	path?: string,
): void {
	for (const key of Object.keys(obj)) {
		const desc = Object.getOwnPropertyDescriptor(obj, key);
		if (desc !== undefined && !("value" in desc)) {
			fail(`${context}: accessor property "${key}" is not allowed`, path);
		}
	}
}

function checkAllowedKeys(
	obj: Record<string, unknown>,
	allowed: Set<string>,
	context: string,
	path?: string,
): void {
	for (const key of Object.keys(obj)) {
		if (!allowed.has(key)) {
			fail(
				`${context}: unknown property "${key}" (allowed: ${[...allowed].join(", ")})`,
				path,
			);
		}
	}
}

const MAX_JSON_DEPTH = 512;

/**
 * Deep-clones a JSON value and rejects non-JSON values (undefined, functions,
 * symbols, bigints, NaN/Infinity, cycles, and class instances).
 */
export function cloneJsonValue(
	value: unknown,
	seen: WeakSet<object> = new WeakSet(),
	depth = 0,
): JsonValue {
	if (depth > MAX_JSON_DEPTH) {
		throw new SchemaError("JSON default exceeds maximum nesting depth");
	}
	if (
		value === null ||
		typeof value === "string" ||
		typeof value === "boolean"
	) {
		return value;
	}
	if (typeof value === "number") {
		if (!Number.isFinite(value)) {
			throw new SchemaError("JSON default must be a finite number");
		}
		return value;
	}
	if (Array.isArray(value)) {
		if (seen.has(value)) {
			throw new SchemaError("JSON default cannot contain circular references");
		}
		seen.add(value);
		const out: JsonValue[] = [];
		for (let i = 0; i < value.length; i++) {
			if (!Object.hasOwn(value, i)) {
				throw new SchemaError("JSON default cannot contain sparse array holes");
			}
			out.push(cloneJsonValue(value[i], seen, depth + 1));
		}
		seen.delete(value);
		return out;
	}
	if (typeof value === "object") {
		const proto = Object.getPrototypeOf(value);
		if (proto !== Object.prototype && proto !== null) {
			throw new SchemaError("JSON default must be a plain object");
		}
		if (seen.has(value)) {
			throw new SchemaError("JSON default cannot contain circular references");
		}
		seen.add(value);
		const out: { [key: string]: JsonValue } = {};
		const record = value as Record<string, unknown>;
		for (const key of Object.keys(record)) {
			const desc = Object.getOwnPropertyDescriptor(record, key);
			if (desc !== undefined && !("value" in desc)) {
				throw new SchemaError(`JSON default cannot contain accessor "${key}"`);
			}
			const cloned = cloneJsonValue(record[key], seen, depth + 1);
			Object.defineProperty(out, key, {
				value: cloned,
				enumerable: true,
				writable: true,
				configurable: true,
			});
		}
		seen.delete(value);
		return out;
	}
	throw new SchemaError(`Invalid JSON default of type "${typeof value}"`);
}

function assertRange(
	num: number,
	spec: VarSpec,
	failDefault: (reason: string) => never,
): void {
	if (spec.min !== undefined && num < spec.min) {
		failDefault(`must be >= ${spec.min}`);
	}
	if (spec.max !== undefined && num > spec.max) {
		failDefault(`must be <= ${spec.max}`);
	}
}

function assertStringConstraints(
	str: string,
	spec: VarSpec,
	failDefault: (reason: string) => never,
): void {
	if (spec.min !== undefined && str.length < spec.min) {
		failDefault(`length must be >= ${spec.min}`);
	}
	if (spec.max !== undefined && str.length > spec.max) {
		failDefault(`length must be <= ${spec.max}`);
	}
	if (spec.pattern !== undefined && !new RegExp(spec.pattern).test(str)) {
		failDefault("does not match pattern");
	}
}

export function assertDefault(key: string, spec: VarSpec, path?: string): void {
	const val = spec.default;
	if (val === undefined) return;

	const failDefault = (reason: string): never => {
		const detail = spec.secret ? "invalid default" : reason;
		fail(
			`Invalid default for "${key}" (/vars/${escapePointer(key)}/default): ${detail}`,
			path,
		);
	};

	switch (spec.type) {
		case "string": {
			if (typeof val !== "string") failDefault("expected string");
			assertStringConstraints(val as string, spec, failDefault);
			break;
		}
		case "int": {
			if (typeof val === "string") {
				failDefault(`expected integer (write ${val} without quotes)`);
			}
			if (typeof val !== "number" || !Number.isInteger(val)) {
				failDefault("expected integer");
			}
			assertRange(val as number, spec, failDefault);
			break;
		}
		case "number": {
			if (typeof val === "string") {
				failDefault(`expected finite number (write ${val} without quotes)`);
			}
			if (typeof val !== "number" || !Number.isFinite(val)) {
				failDefault("expected finite number");
			}
			assertRange(val as number, spec, failDefault);
			break;
		}
		case "boolean": {
			if (typeof val === "string") {
				failDefault(`expected boolean (write ${val} without quotes)`);
			}
			if (typeof val !== "boolean") failDefault("expected boolean");
			break;
		}
		case "port": {
			if (typeof val === "string") {
				failDefault(`expected port (write ${val} without quotes)`);
			}
			if (
				typeof val !== "number" ||
				!Number.isInteger(val) ||
				val < 1 ||
				val > 65535
			) {
				failDefault("expected port (1-65535)");
			}
			assertRange(val as number, spec, failDefault);
			break;
		}
		case "url": {
			if (typeof val !== "string") failDefault("expected URL string");
			const str = val as string;
			let parsed: URL;
			try {
				parsed = new URL(str);
			} catch {
				failDefault("invalid URL");
				return;
			}
			if (spec.protocols !== undefined) {
				const proto = parsed.protocol.replace(/:$/, "").toLowerCase();
				if (!spec.protocols.includes(proto)) {
					failDefault(`protocol "${proto}" not allowed`);
				}
			}
			assertStringConstraints(str, spec, failDefault);
			break;
		}
		case "email": {
			if (typeof val !== "string" || !EMAIL_RE.test(val)) {
				failDefault("invalid email");
			}
			assertStringConstraints(val as string, spec, failDefault);
			break;
		}
		case "enum": {
			if (typeof val !== "string" || !spec.values?.includes(val)) {
				failDefault("value not in enum");
			}
			break;
		}
		case "json": {
			try {
				cloneJsonValue(val);
			} catch (err) {
				failDefault(
					err instanceof Error ? err.message : "invalid JSON default",
				);
			}
			break;
		}
	}
}

export function validateBound(
	type: VarType,
	boundName: "min" | "max",
	value: unknown,
	path?: string,
	context?: string,
): number {
	const prefix = context !== undefined ? `${context}: ` : "";
	if (NO_RANGE_TYPES.has(type)) {
		fail(`${prefix}${boundName} is not supported on type "${type}"`, path);
	}
	if (typeof value !== "number" || !Number.isFinite(value)) {
		fail(`${prefix}${boundName} must be a finite number`, path);
	}
	if (LENGTH_TYPES.has(type) && (!Number.isInteger(value) || value < 0)) {
		fail(
			`${prefix}${boundName} on type "${type}" must be a whole number >= 0`,
			path,
		);
	}
	if (
		type === "port" &&
		(!Number.isInteger(value) || value < 1 || value > 65535)
	) {
		fail(
			`${prefix}${boundName} on type "port" must be an integer between 1 and 65535`,
			path,
		);
	}
	return value;
}

export function normalizeProtocols(
	protocols: unknown,
	path?: string,
	context?: string,
): string[] {
	const prefix = context !== undefined ? `${context}: ` : "";
	if (!Array.isArray(protocols) || protocols.length === 0) {
		fail(`${prefix}protocols must be a non-empty array of strings`, path);
	}
	const out: string[] = [];
	for (let i = 0; i < protocols.length; i++) {
		const item = protocols[i];
		if (typeof item !== "string") {
			fail(`${prefix}protocols[${i}] must be a string`, path);
		}
		const normalized = item.replace(/:$/, "").toLowerCase();
		if (normalized === "") {
			fail(`${prefix}protocols[${i}] must not be empty`, path);
		}
		out.push(normalized);
	}
	return out;
}

/**
 * Validates and normalizes a single VarSpec, returning a clean deep copy.
 */
export function validateVarSpec(
	key: string,
	rawSpec: unknown,
	path?: string,
): VarSpec {
	if (key === "__proto__" || !IDENTIFIER_RE.test(key)) {
		fail(`Invalid variable name "${key}"`, path);
	}
	const ep = escapePointer(key);
	if (!isPlainObject(rawSpec)) {
		fail(`/vars/${ep}: expected an object`, path);
	}
	assertNoAccessors(rawSpec, `/vars/${ep}`, path);
	checkAllowedKeys(rawSpec, COMPILED_VAR_KEYS, `/vars/${ep}`, path);

	const rawType = rawSpec.type;
	if (typeof rawType !== "string" || !VAR_TYPES.has(rawType as VarType)) {
		fail(`/vars/${ep}/type: invalid or missing type`, path);
	}
	const type = rawType as VarType;

	if (typeof rawSpec.required !== "boolean") {
		fail(`/vars/${ep}/required: required must be a boolean`, path);
	}
	if (typeof rawSpec.secret !== "boolean") {
		fail(`/vars/${ep}/secret: secret must be a boolean`, path);
	}

	const spec: VarSpec = {
		type,
		required: rawSpec.required,
		secret: rawSpec.secret,
	};

	if (rawSpec.description !== undefined) {
		if (typeof rawSpec.description !== "string") {
			fail(`/vars/${ep}/description: description must be a string`, path);
		}
		spec.description = rawSpec.description;
	}

	if (rawSpec.pattern !== undefined) {
		if (!PATTERN_TYPES.has(type)) {
			fail(
				`/vars/${ep}/pattern: pattern is not supported on type "${type}"`,
				path,
			);
		}
		if (typeof rawSpec.pattern !== "string") {
			fail(`/vars/${ep}/pattern: pattern must be a string`, path);
		}
		try {
			new RegExp(rawSpec.pattern);
		} catch {
			fail(`/vars/${ep}/pattern: invalid regular expression in pattern`, path);
		}
		spec.pattern = rawSpec.pattern;
	}

	if (rawSpec.min !== undefined) {
		spec.min = validateBound(type, "min", rawSpec.min, path, `/vars/${ep}/min`);
	}
	if (rawSpec.max !== undefined) {
		spec.max = validateBound(type, "max", rawSpec.max, path, `/vars/${ep}/max`);
	}
	if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
		fail(
			`/vars/${ep}/min: min (${spec.min}) cannot be greater than max (${spec.max})`,
			path,
		);
	}

	if (type === "enum") {
		if (!Array.isArray(rawSpec.values) || rawSpec.values.length === 0) {
			fail(
				`/vars/${ep}/values: enum requires a non-empty array of values`,
				path,
			);
		}
		for (let i = 0; i < rawSpec.values.length; i++) {
			if (typeof rawSpec.values[i] !== "string") {
				fail(`/vars/${ep}/values/${i}: must be a string`, path);
			}
		}
		const values = rawSpec.values as string[];
		if (new Set(values).size !== values.length) {
			fail(`/vars/${ep}/values: enum values must be unique`, path);
		}
		spec.values = [...values];
	} else if (rawSpec.values !== undefined) {
		fail(`/vars/${ep}/values: values is only allowed on type "enum"`, path);
	}

	if (rawSpec.protocols !== undefined) {
		if (type !== "url") {
			fail(
				`/vars/${ep}/protocols: protocols is only allowed on type "url"`,
				path,
			);
		}
		spec.protocols = normalizeProtocols(
			rawSpec.protocols,
			path,
			`/vars/${ep}/protocols`,
		);
	}

	if (Object.hasOwn(rawSpec, "default")) {
		try {
			spec.default = cloneJsonValue(rawSpec.default);
		} catch (err) {
			fail(
				`Invalid default for "${key}" (/vars/${ep}/default): ${err instanceof Error ? err.message : String(err)}`,
				path ?? key,
			);
		}
		assertDefault(key, spec, path ?? key);
	}

	return spec;
}

/**
 * Validates a compiled Schema object (from defineSchema or a module's default export).
 */
export function validateSchema(raw: unknown, path?: string): Schema {
	if (!isPlainObject(raw)) {
		fail("Schema must be a plain object", path);
	}
	assertNoAccessors(raw, "schema", path);
	checkAllowedKeys(raw, COMPILED_TOP_KEYS, "schema", path);

	if (!isPlainObject(raw.options)) {
		fail("schema.options must be a plain object", path);
	}
	assertNoAccessors(raw.options, "schema.options", path);
	checkAllowedKeys(raw.options, COMPILED_OPT_KEYS, "schema.options", path);
	if (typeof raw.options.strict !== "boolean") {
		fail("schema.options.strict must be a boolean", path);
	}

	if (!isPlainObject(raw.vars)) {
		fail("schema.vars must be a plain object", path);
	}
	assertNoAccessors(raw.vars, "schema.vars", path);

	const outVars = Object.create(null) as Record<string, VarSpec>;
	for (const key of Object.keys(raw.vars)) {
		outVars[key] = validateVarSpec(key, raw.vars[key], path);
	}

	return {
		vars: outVars,
		options: { strict: raw.options.strict },
	};
}
