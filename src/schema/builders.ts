import {
	IDENTIFIER_RE,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./model.ts";

export const PATTERN_TYPES = new Set<VarType>(["string", "url", "email"]);
export const NO_RANGE_TYPES = new Set<VarType>(["boolean", "enum", "json"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

declare const SCHEMA_TYPE: unique symbol;

export interface TypedSchema<
	// biome-ignore lint/suspicious/noExplicitAny: public contract uses Builder<any, any>
	T extends Record<string, Builder<any, any>>,
> extends Schema {
	readonly [SCHEMA_TYPE]?: T;
}

type InferBuilderOut<B> =
	B extends Builder<infer Out, infer Req>
		? Req extends false
			? Out | undefined
			: Out
		: never;

export type InferEnv<S> =
	S extends TypedSchema<infer T>
		? { -readonly [K in keyof T]: InferBuilderOut<T[K]> }
		: never;

function cloneSpec(spec: VarSpec): VarSpec {
	const copy: VarSpec = {
		type: spec.type,
		required: spec.required,
		secret: spec.secret,
	};
	if (spec.default !== undefined) copy.default = spec.default;
	if (spec.description !== undefined) copy.description = spec.description;
	if (spec.pattern !== undefined) copy.pattern = spec.pattern;
	if (spec.min !== undefined) copy.min = spec.min;
	if (spec.max !== undefined) copy.max = spec.max;
	if (spec.values !== undefined) copy.values = [...spec.values];
	if (spec.protocols !== undefined) copy.protocols = [...spec.protocols];
	return copy;
}

export class Builder<Out, Req extends boolean = true> {
	readonly #spec: VarSpec;

	constructor(spec: VarSpec) {
		this.#spec = cloneSpec(spec);
	}

	optional(): Builder<Out, false> {
		const next = cloneSpec(this.#spec);
		next.required = false;
		return new Builder<Out, false>(next);
	}

	default(value: Out): Builder<Out, true> {
		const next = cloneSpec(this.#spec);
		next.default = value as string | number | boolean;
		next.required = true;
		return new Builder<Out, true>(next);
	}

	secret(): Builder<Out, Req> {
		const next = cloneSpec(this.#spec);
		next.secret = true;
		return new Builder<Out, Req>(next);
	}

	description(text: string): Builder<Out, Req> {
		const next = cloneSpec(this.#spec);
		next.description = text;
		return new Builder<Out, Req>(next);
	}

	pattern(re: RegExp | string): Builder<Out, Req> {
		if (!PATTERN_TYPES.has(this.#spec.type)) {
			throw new SchemaError(
				`.pattern() is not supported on type "${this.#spec.type}"`,
			);
		}
		let source: string;
		if (re instanceof RegExp) {
			if (re.flags !== "") {
				throw new SchemaError("RegExp flags are not supported in .pattern()");
			}
			source = re.source;
		} else {
			try {
				new RegExp(re);
			} catch {
				throw new SchemaError("Invalid regular expression in .pattern()");
			}
			source = re;
		}
		const next = cloneSpec(this.#spec);
		next.pattern = source;
		return new Builder<Out, Req>(next);
	}

	min(n: number): Builder<Out, Req> {
		if (NO_RANGE_TYPES.has(this.#spec.type)) {
			throw new SchemaError(
				`.min() is not supported on type "${this.#spec.type}"`,
			);
		}
		if (!Number.isFinite(n)) {
			throw new SchemaError(".min() requires a finite number");
		}
		if (this.#spec.max !== undefined && n > this.#spec.max) {
			throw new SchemaError(
				`.min(${n}) cannot be greater than .max(${this.#spec.max})`,
			);
		}
		const next = cloneSpec(this.#spec);
		next.min = n;
		return new Builder<Out, Req>(next);
	}

	max(n: number): Builder<Out, Req> {
		if (NO_RANGE_TYPES.has(this.#spec.type)) {
			throw new SchemaError(
				`.max() is not supported on type "${this.#spec.type}"`,
			);
		}
		if (!Number.isFinite(n)) {
			throw new SchemaError(".max() requires a finite number");
		}
		if (this.#spec.min !== undefined && this.#spec.min > n) {
			throw new SchemaError(
				`.min(${this.#spec.min}) cannot be greater than .max(${n})`,
			);
		}
		const next = cloneSpec(this.#spec);
		next.max = n;
		return new Builder<Out, Req>(next);
	}

	toSpec(): VarSpec {
		return cloneSpec(this.#spec);
	}
}

function baseSpec(type: VarType): VarSpec {
	return { type, required: true, secret: false };
}

export const e = {
	string(): Builder<string, true> {
		return new Builder<string, true>(baseSpec("string"));
	},
	int(): Builder<number, true> {
		return new Builder<number, true>(baseSpec("int"));
	},
	number(): Builder<number, true> {
		return new Builder<number, true>(baseSpec("number"));
	},
	boolean(): Builder<boolean, true> {
		return new Builder<boolean, true>(baseSpec("boolean"));
	},
	url(opts?: { protocols?: string[] }): Builder<string, true> {
		const spec = baseSpec("url");
		if (opts?.protocols !== undefined) {
			if (opts.protocols.length === 0) {
				throw new SchemaError("url protocols must not be empty");
			}
			spec.protocols = opts.protocols.map((p) =>
				p.replace(/:$/, "").toLowerCase(),
			);
		}
		return new Builder<string, true>(spec);
	},
	port(): Builder<number, true> {
		return new Builder<number, true>(baseSpec("port"));
	},
	email(): Builder<string, true> {
		return new Builder<string, true>(baseSpec("email"));
	},
	enum<const V extends readonly [string, ...string[]]>(
		values: V,
	): Builder<V[number], true> {
		if (!Array.isArray(values) || values.length === 0) {
			throw new SchemaError("enum requires a non-empty list of values");
		}
		if (new Set(values).size !== values.length) {
			throw new SchemaError("enum values must be unique");
		}
		const spec = baseSpec("enum");
		spec.values = [...values];
		return new Builder<V[number], true>(spec);
	},
	json<T = unknown>(): Builder<T, true> {
		return new Builder<T, true>(baseSpec("json"));
	},
};

function assertRange(
	num: number,
	spec: VarSpec,
	fail: (reason: string) => never,
): void {
	if (spec.min !== undefined && num < spec.min) fail(`must be >= ${spec.min}`);
	if (spec.max !== undefined && num > spec.max) fail(`must be <= ${spec.max}`);
}

function assertStringConstraints(
	str: string,
	spec: VarSpec,
	fail: (reason: string) => never,
): void {
	if (spec.min !== undefined && str.length < spec.min) {
		fail(`length must be >= ${spec.min}`);
	}
	if (spec.max !== undefined && str.length > spec.max) {
		fail(`length must be <= ${spec.max}`);
	}
	if (spec.pattern !== undefined && !new RegExp(spec.pattern).test(str)) {
		fail("does not match pattern");
	}
}

export function assertDefault(key: string, spec: VarSpec): void {
	const val = spec.default;
	if (val === undefined) return;

	const fail = (reason: string): never => {
		const detail = spec.secret ? "invalid default" : reason;
		throw new SchemaError(`Invalid default for "${key}": ${detail}`, key);
	};

	switch (spec.type) {
		case "string": {
			if (typeof val !== "string") fail("expected string");
			assertStringConstraints(val as string, spec, fail);
			break;
		}
		case "int": {
			if (typeof val !== "number" || !Number.isInteger(val)) {
				fail("expected integer");
			}
			assertRange(val as number, spec, fail);
			break;
		}
		case "number": {
			if (typeof val !== "number" || !Number.isFinite(val)) {
				fail("expected finite number");
			}
			assertRange(val as number, spec, fail);
			break;
		}
		case "boolean": {
			if (typeof val !== "boolean") fail("expected boolean");
			break;
		}
		case "port": {
			if (
				typeof val !== "number" ||
				!Number.isInteger(val) ||
				val < 1 ||
				val > 65535
			) {
				fail("expected port (1-65535)");
			}
			assertRange(val as number, spec, fail);
			break;
		}
		case "url": {
			if (typeof val !== "string") fail("expected URL string");
			const str = val as string;
			let parsed: URL;
			try {
				parsed = new URL(str);
			} catch {
				fail("invalid URL");
				return;
			}
			if (spec.protocols !== undefined) {
				const proto = parsed.protocol.replace(/:$/, "").toLowerCase();
				if (!spec.protocols.includes(proto)) {
					fail(`protocol "${proto}" not allowed`);
				}
			}
			assertStringConstraints(str, spec, fail);
			break;
		}
		case "email": {
			if (typeof val !== "string" || !EMAIL_RE.test(val)) {
				fail("invalid email");
			}
			assertStringConstraints(val as string, spec, fail);
			break;
		}
		case "enum": {
			if (typeof val !== "string" || !spec.values?.includes(val)) {
				fail("value not in enum");
			}
			break;
		}
		case "json":
			break;
	}
}

export function defineSchema<
	// biome-ignore lint/suspicious/noExplicitAny: public contract uses Builder<any, any>
	const T extends Record<string, Builder<any, any>>,
>(vars: T, options?: { strict?: boolean }): TypedSchema<T> {
	const outVars = Object.create(null) as Record<string, VarSpec>;
	for (const key of Object.keys(vars)) {
		if (key === "__proto__" || !IDENTIFIER_RE.test(key)) {
			throw new SchemaError(`Invalid variable name "${key}"`, key);
		}
		const builder = vars[key];
		if (builder === undefined) continue;
		const spec = builder.toSpec();
		assertDefault(key, spec);
		outVars[key] = spec;
	}
	return {
		vars: outVars,
		options: { strict: options?.strict ?? false },
	};
}
