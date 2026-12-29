import type { Diagnostic } from "../report/diagnostic.ts";
import type { InferEnv, TypedSchema } from "../schema/builders.ts";
import type { Schema } from "../schema/model.ts";
import { validate } from "../validate/validate.ts";

export class EnvValidationError extends Error {
	readonly diagnostics: Diagnostic[];

	constructor(diagnostics: Diagnostic[]) {
		const lines = diagnostics.map((d) =>
			d.key !== undefined ? `  - ${d.key}: ${d.message}` : `  - ${d.message}`,
		);
		super(`Invalid environment:\n${lines.join("\n")}`);
		this.name = "EnvValidationError";
		this.diagnostics = diagnostics;
	}
}

export interface CreateEnvOptions {
	source?: Record<string, string | undefined>;
}

export function createEnv<S extends Schema>(
	schema: S,
	opts?: CreateEnvOptions,
): S extends TypedSchema<infer T>
	? string extends keyof T
		? Readonly<Record<string, unknown>>
		: keyof T extends never
			? Readonly<Record<string, unknown>>
			: Readonly<InferEnv<S>>
	: Readonly<Record<string, unknown>>;
export function createEnv(
	schema: Schema,
	opts?: CreateEnvOptions,
): Readonly<Record<string, unknown>> {
	const result = validate(schema, {
		kind: "process",
		env: opts?.source ?? process.env,
	});
	const errors = result.diagnostics.filter((d) => d.severity === "error");
	if (errors.length > 0) {
		throw new EnvValidationError(errors);
	}
	for (const key of Object.keys(schema.vars)) {
		if (!Object.hasOwn(result.values, key)) {
			Object.defineProperty(result.values, key, {
				value: undefined,
				enumerable: true,
				writable: true,
				configurable: true,
			});
		}
	}
	return Object.freeze(result.values);
}
