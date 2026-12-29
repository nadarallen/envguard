import {
	type JsonValue,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./model.ts";
import {
	cloneJsonValue,
	normalizeProtocols,
	PATTERN_TYPES,
	validateBound,
	validateSchema,
} from "./validate.ts";

declare const SCHEMA_TYPE: unique symbol;

export interface TypedSchema<
	// biome-ignore lint/suspicious/noExplicitAny: public contract uses Builder<any, any, any>
	T extends Record<string, Builder<any, any, any>>,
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
	if (Object.hasOwn(spec, "default")) {
		try {
			copy.default = cloneJsonValue(spec.default);
		} catch {
			// Not a JSON value: defineSchema reports it with the name of the variable.
			copy.default = spec.default as JsonValue;
		}
	}
	if (spec.description !== undefined) copy.description = spec.description;
	if (spec.pattern !== undefined) copy.pattern = spec.pattern;
	if (spec.min !== undefined) copy.min = spec.min;
	if (spec.max !== undefined) copy.max = spec.max;
	if (spec.values !== undefined) copy.values = [...spec.values];
	if (spec.protocols !== undefined) copy.protocols = [...spec.protocols];
	return copy;
}

export class Builder<
	Out,
	Req extends boolean = true,
	HasDefault extends boolean = false,
> {
	readonly #spec: VarSpec;

	constructor(spec: VarSpec) {
		this.#spec = cloneSpec(spec);
	}

	optional(): Builder<Out, HasDefault extends true ? true : false, HasDefault> {
		const next = cloneSpec(this.#spec);
		if (next.default === undefined) {
			next.required = false;
		}
		return new Builder<Out, HasDefault extends true ? true : false, HasDefault>(
			next,
		);
	}

	default(value: Out): Builder<Out, true, true> {
		const next = cloneSpec(this.#spec);
		try {
			next.default = cloneJsonValue(value);
		} catch {
			next.default = value as JsonValue;
		}
		next.required = true;
		return new Builder<Out, true, true>(next);
	}

	secret(): Builder<Out, Req, HasDefault> {
		const next = cloneSpec(this.#spec);
		next.secret = true;
		return new Builder<Out, Req, HasDefault>(next);
	}

	description(text: string): Builder<Out, Req, HasDefault> {
		const next = cloneSpec(this.#spec);
		next.description = text;
		return new Builder<Out, Req, HasDefault>(next);
	}

	pattern(re: RegExp | string): Builder<Out, Req, HasDefault> {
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
		return new Builder<Out, Req, HasDefault>(next);
	}

	min(n: number): Builder<Out, Req, HasDefault> {
		validateBound(this.#spec.type, "min", n);
		if (this.#spec.max !== undefined && n > this.#spec.max) {
			throw new SchemaError(
				`.min(${n}) cannot be greater than .max(${this.#spec.max})`,
			);
		}
		const next = cloneSpec(this.#spec);
		next.min = n;
		return new Builder<Out, Req, HasDefault>(next);
	}

	max(n: number): Builder<Out, Req, HasDefault> {
		validateBound(this.#spec.type, "max", n);
		if (this.#spec.min !== undefined && this.#spec.min > n) {
			throw new SchemaError(
				`.min(${this.#spec.min}) cannot be greater than .max(${n})`,
			);
		}
		const next = cloneSpec(this.#spec);
		next.max = n;
		return new Builder<Out, Req, HasDefault>(next);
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
			spec.protocols = normalizeProtocols(opts.protocols);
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

export function defineSchema<
	// biome-ignore lint/suspicious/noExplicitAny: public contract uses Builder<any, any, any>
	const T extends Record<string, Builder<any, any, any>>,
>(vars: T, options?: { strict?: boolean }): TypedSchema<T> {
	const rawVars = Object.create(null) as Record<string, VarSpec>;
	for (const key of Object.keys(vars)) {
		const builder = vars[key];
		if (builder === undefined) continue;
		if (typeof builder?.toSpec !== "function") {
			throw new SchemaError(
				`"${key}" must be a builder such as e.string(), directly in defineSchema({ ... })`,
			);
		}
		rawVars[key] = builder.toSpec();
	}
	return validateSchema({
		vars: rawVars,
		options: { strict: options?.strict ?? false },
	}) as TypedSchema<T>;
}
