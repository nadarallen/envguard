import type { Entry, ParsedFile } from "../parse/dotenv.ts";
import {
	type Diagnostic,
	diag,
	sortDiagnostics,
} from "../report/diagnostic.ts";
import type { Schema } from "../schema/model.ts";

export interface CheckDriftInput {
	schema: Schema;
	example?: ParsedFile;
	env?: ParsedFile | Record<string, string | undefined>;
}

function isParsedFile(
	env: ParsedFile | Record<string, string | undefined> | undefined,
): env is ParsedFile {
	return (
		env !== undefined &&
		typeof (env as ParsedFile).file === "string" &&
		Array.isArray((env as ParsedFile).entries)
	);
}

/**
 * Index entries by key, keeping the last occurrence so duplicate keys
 * produce a single diagnostic at their final line.
 */
function indexLastEntries(entries: readonly Entry[]): Map<string, Entry> {
	const map = new Map<string, Entry>();
	for (const entry of entries) {
		map.set(entry.key, entry);
	}
	return map;
}

export function checkDrift(input: CheckDriftInput): Diagnostic[] {
	const { schema, example, env } = input;
	if (!example) {
		return [];
	}

	const diagnostics: Diagnostic[] = [];
	const exampleEntries = indexLastEntries(example.entries);

	// EG010: schema keys missing from example
	for (const key of Object.keys(schema.vars)) {
		if (!exampleEntries.has(key)) {
			diagnostics.push(
				diag(
					"EG010",
					`Key "${key}" is in schema but missing from ${example.file}`,
					{
						key,
						file: example.file,
						line: 1,
						hint: `Add ${key} to ${example.file}.`,
					},
				),
			);
		}
	}

	// EG011: example keys not in schema
	for (const [key, entry] of exampleEntries) {
		if (!Object.hasOwn(schema.vars, key)) {
			diagnostics.push(
				diag(
					"EG011",
					`Key "${key}" in ${example.file} is not defined in schema`,
					{
						key,
						file: example.file,
						line: entry.line,
						hint: `Add ${key} to the schema or remove it from ${example.file}.`,
					},
				),
			);
		}
	}

	// EG012: env-file keys not in example (skipped for process records)
	if (isParsedFile(env)) {
		const envEntries = indexLastEntries(env.entries);
		for (const [key, entry] of envEntries) {
			if (!exampleEntries.has(key)) {
				diagnostics.push(
					diag(
						"EG012",
						`Key "${key}" in ${env.file} is not documented in ${example.file}`,
						{
							key,
							file: env.file,
							line: entry.line,
							hint: `Add ${key} to ${example.file} or remove it from ${env.file}.`,
						},
					),
				);
			}
		}
	}

	return sortDiagnostics(diagnostics);
}
