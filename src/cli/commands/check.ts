import * as path from "node:path";
import { checkDrift } from "../../drift/drift.ts";
import { type ParsedFile, parseDotenv } from "../../parse/dotenv.ts";
import {
	type Diagnostic,
	sortDiagnostics,
	summarize,
} from "../../report/diagnostic.ts";
import { formatGithub } from "../../report/github.ts";
import { formatJson } from "../../report/json.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { formatText } from "../../report/text.ts";
import { compileJsonSchema } from "../../schema/json.ts";
import { loadSchema } from "../../schema/load.ts";
import { type Schema, SchemaError } from "../../schema/model.ts";
import { trackedEnvFindings } from "../../secrets/git.ts";
import { scanParsed } from "../../secrets/scan.ts";
import { type Source, validate } from "../../validate/validate.ts";
import type { Io } from "../io.ts";

export interface CheckOptions {
	schema?: string;
	env: string;
	example: string;
	fromProcess: boolean;
	strict: boolean;
	noDrift: boolean;
	noSecrets: boolean;
	format: "text" | "json" | "github";
	maxWarnings?: number;
	quiet: boolean;
}

function appendAll(target: Diagnostic[], items: readonly Diagnostic[]): void {
	for (const item of items) {
		target.push(item);
	}
}

function toRelativePosix(cwd: string, targetPath: string): string {
	const rel = path.relative(cwd, targetPath);
	return rel.split(path.sep).join("/");
}

async function resolveAndLoadSchema(
	schemaOpt: string | undefined,
	io: Io,
): Promise<Schema> {
	if (schemaOpt !== undefined) {
		const resolved = path.resolve(io.cwd, schemaOpt);
		if (resolved.endsWith(".json")) {
			const content = await io.readFile(resolved);
			if (content !== null) {
				let parsed: unknown;
				try {
					parsed = JSON.parse(content);
				} catch (err) {
					const msg = err instanceof Error ? err.message : String(err);
					throw new SchemaError(
						`Invalid JSON in ${resolved}: ${msg}`,
						resolved,
					);
				}
				return compileJsonSchema(parsed, toRelativePosix(io.cwd, resolved));
			}
		}
		return loadSchema(resolved);
	}

	const defaultJson = path.resolve(io.cwd, "env.schema.json");
	const jsonContent = await io.readFile(defaultJson);
	if (jsonContent !== null) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(jsonContent);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			throw new SchemaError(
				`Invalid JSON in ${defaultJson}: ${msg}`,
				defaultJson,
			);
		}
		return compileJsonSchema(parsed, "env.schema.json");
	}

	return loadSchema(io.cwd);
}

export async function runCheck(opts: CheckOptions, io: Io): Promise<number> {
	let schema: Schema;
	try {
		schema = await resolveAndLoadSchema(opts.schema, io);
	} catch (err) {
		if (err instanceof SchemaError) {
			io.stderr(`${sanitizeText(err.message, { preserveNewlines: true })}\n`);
			if (opts.format === "json") {
				io.stdout(formatJson([]));
			}
			return 2;
		}
		throw err;
	}

	let source: Source;
	let parsedEnv: ParsedFile | undefined;
	let envRel: string | undefined;

	if (opts.fromProcess) {
		source = { kind: "process", env: io.env };
	} else {
		const envPath = path.resolve(io.cwd, opts.env);
		envRel = toRelativePosix(io.cwd, envPath);
		const envContent = await io.readFile(envPath);
		if (envContent === null) {
			if (!opts.quiet) {
				io.stderr(`notice: env file not found: ${sanitizeText(envRel)}\n`);
			}
			parsedEnv = { file: envRel, entries: [], diagnostics: [] };
			source = { kind: "file", parsed: parsedEnv };
		} else {
			parsedEnv = parseDotenv(envContent, envRel);
			source = { kind: "file", parsed: parsedEnv };
		}
	}

	const diagnostics: Diagnostic[] = [];
	appendAll(
		diagnostics,
		validate(schema, source, { strict: opts.strict }).diagnostics,
	);

	let parsedExample: ParsedFile | undefined;
	if (!opts.noDrift || !opts.noSecrets) {
		const examplePath = path.resolve(io.cwd, opts.example);
		const exampleRel = toRelativePosix(io.cwd, examplePath);
		const exampleContent = await io.readFile(examplePath);
		if (exampleContent === null) {
			if (!opts.noDrift && !opts.quiet) {
				io.stderr(
					`notice: example file not found: ${sanitizeText(exampleRel)}\n`,
				);
			}
		} else {
			parsedExample = parseDotenv(exampleContent, exampleRel);
			appendAll(diagnostics, parsedExample.diagnostics);
			if (!opts.noDrift) {
				appendAll(
					diagnostics,
					checkDrift(
						parsedEnv !== undefined
							? { schema, example: parsedExample, env: parsedEnv }
							: { schema, example: parsedExample },
					),
				);
			}
		}
	}

	if (!opts.noSecrets) {
		if (parsedExample !== undefined) {
			appendAll(diagnostics, scanParsed(parsedExample, "example"));
		}
		try {
			const isRepo = await io.git.isRepo();
			if (!isRepo) {
				if (!opts.quiet) {
					io.stderr(
						"notice: not a git repository; skipping git-based checks\n",
					);
				}
			} else {
				appendAll(diagnostics, await trackedEnvFindings(io.git));
				if (
					!opts.fromProcess &&
					parsedEnv !== undefined &&
					envRel !== undefined
				) {
					const tracked = await io.git.trackedFiles([envRel]);
					if (tracked.includes(envRel)) {
						appendAll(diagnostics, scanParsed(parsedEnv, "env"));
					}
				}
			}
		} catch {
			if (!opts.quiet) {
				io.stderr("notice: git unavailable; skipping git-based checks\n");
			}
		}
	}

	const sorted = sortDiagnostics(diagnostics);
	const summary = summarize(sorted);

	if (opts.format === "json") {
		io.stdout(formatJson(sorted));
	} else if (opts.format === "github") {
		io.stdout(formatGithub(sorted));
	} else {
		const useColor =
			io.isTTY &&
			!Object.hasOwn(io.env, "NO_COLOR") &&
			io.env.TERM !== "dumb" &&
			opts.format === "text";
		const displayed = opts.quiet
			? sorted.filter((d) => d.severity === "error")
			: sorted;
		io.stdout(formatText(displayed, { color: useColor }));
	}

	if (summary.errors > 0) {
		return 1;
	}
	if (opts.maxWarnings !== undefined && summary.warnings > opts.maxWarnings) {
		return 1;
	}
	return 0;
}
