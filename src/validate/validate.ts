import type { Entry, ParsedFile } from "../parse/dotenv.ts";
import {
	type Diagnostic,
	diag,
	sortDiagnostics,
} from "../report/diagnostic.ts";
import type { Schema } from "../schema/model.ts";
import { coerce } from "./formats.ts";

export type Source =
	| { kind: "file"; parsed: ParsedFile }
	| { kind: "process"; env: Record<string, string | undefined> };

export interface ValidateOptions {
	strict?: boolean;
}

export interface ValidateResult {
	ok: boolean;
	values: Record<string, unknown>;
	diagnostics: Diagnostic[];
}

function setProp(
	target: Record<string, unknown>,
	key: string,
	value: unknown,
): void {
	// Define as own data property so keys like "__proto__" cannot mutate prototypes.
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true,
	});
}

export function validate(
	schema: Schema,
	source: Source,
	opts?: ValidateOptions,
): ValidateResult {
	const values: Record<string, unknown> = {};
	const diagnostics: Diagnostic[] = [];

	const entryMap = new Map<string, Entry>();
	if (source.kind === "file") {
		// One by one: a call with very many arguments overflows the stack.
		for (const d of source.parsed.diagnostics) {
			diagnostics.push(d);
		}
		for (const entry of source.parsed.entries) {
			// Last occurrence wins for duplicate keys.
			entryMap.set(entry.key, entry);
		}
	}

	for (const [key, spec] of Object.entries(schema.vars)) {
		let raw: string | undefined;
		let pos: { file?: string; line?: number; column?: number } = {};

		if (source.kind === "file") {
			const entry = entryMap.get(key);
			if (entry !== undefined) {
				raw = entry.value;
				pos = {
					file: source.parsed.file,
					line: entry.line,
					column: entry.column,
				};
			} else {
				pos = { file: source.parsed.file };
			}
		} else if (Object.hasOwn(source.env, key)) {
			raw = source.env[key];
		}

		if (raw === undefined) {
			if (spec.default !== undefined) {
				setProp(values, key, spec.default);
			} else if (spec.required) {
				diagnostics.push(
					diag("EG001", `Missing required variable "${key}"`, {
						key,
						...pos,
					}),
				);
			}
			continue;
		}

		if (raw === "") {
			if (spec.default !== undefined) {
				setProp(values, key, spec.default);
			} else if (spec.required) {
				diagnostics.push(
					diag("EG004", `Variable "${key}" is required and must not be empty`, {
						key,
						...pos,
					}),
				);
			}
			continue;
		}

		const result = coerce(spec, raw);
		if (result.ok) {
			setProp(values, key, result.value);
		} else {
			diagnostics.push(
				diag("EG003", `Invalid value for "${key}": ${result.reason}`, {
					key,
					...pos,
				}),
			);
		}
	}

	if (source.kind === "file") {
		const strict = opts?.strict ?? schema.options.strict;
		const severity = strict ? "error" : "warning";
		for (const [key, entry] of entryMap) {
			if (!Object.hasOwn(schema.vars, key)) {
				diagnostics.push(
					diag("EG002", `Unknown variable "${key}"`, {
						severity,
						key,
						file: source.parsed.file,
						line: entry.line,
						column: entry.column,
					}),
				);
			}
		}
	}

	const sorted = sortDiagnostics(diagnostics);
	const ok = !sorted.some((d) => d.severity === "error");
	return { ok, values, diagnostics: sorted };
}
