import * as path from "node:path";
import { generateAccessor } from "../../generate/accessor.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { type Schema, SchemaError } from "../../schema/model.ts";
import type { Io } from "../io.ts";
import { resolveAndLoadSchema, toRelativePosix } from "./shared.ts";

export interface GenerateOptions {
	schema?: string;
	out: string;
	check: boolean;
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
