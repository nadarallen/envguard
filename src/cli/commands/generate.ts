import * as path from "node:path";
import { generateAccessor } from "../../generate/accessor.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { compileJsonSchema } from "../../schema/json.ts";
import { loadSchema } from "../../schema/load.ts";
import { type Schema, SchemaError } from "../../schema/model.ts";
import type { Io } from "../io.ts";

export interface GenerateOptions {
	schema?: string;
	out: string;
	check: boolean;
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

export async function runGenerate(
	opts: GenerateOptions,
	io: Io,
): Promise<number> {
	let schema: Schema;
	try {
		schema = await resolveAndLoadSchema(opts.schema, io);
	} catch (err) {
		if (err instanceof SchemaError) {
			io.stderr(`${sanitizeText(err.message, { preserveNewlines: true })}\n`);
			return 2;
		}
		throw err;
	}

	const generated = generateAccessor(schema);
	const outPath = path.resolve(io.cwd, opts.out);
	const outRel = toRelativePosix(io.cwd, outPath);

	if (opts.check) {
		const existing = await io.readFile(outPath);
		if (existing === null) {
			io.stderr(`error: generated file is missing: ${sanitizeText(outRel)}\n`);
			return 1;
		}
		const normalized = existing.replaceAll("\r\n", "\n");
		if (normalized !== generated) {
			io.stderr(`error: generated file is stale: ${sanitizeText(outRel)}\n`);
			return 1;
		}
		return 0;
	}

	try {
		await io.writeFile(outPath, generated);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === "ENOENT") {
			io.stderr(
				`error: cannot write ${sanitizeText(outRel)}: parent directory does not exist. Create the directory first.\n`,
			);
			return 2;
		}
		throw err;
	}

	io.stderr(`wrote ${sanitizeText(outRel)}\n`);
	return 0;
}
