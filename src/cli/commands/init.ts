import * as path from "node:path";
import {
	inferSchema,
	renderSchemaJson,
	renderSchemaTs,
} from "../../init/infer.ts";
import { parseDotenv } from "../../parse/dotenv.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { IDENTIFIER_RE } from "../../schema/model.ts";
import type { Io } from "../io.ts";

export interface InitOptions {
	example: string;
	format: "ts" | "json";
	out?: string;
	force: boolean;
}

function toRelativePosix(cwd: string, targetPath: string): string {
	const rel = path.relative(cwd, targetPath);
	return rel.split(path.sep).join("/");
}

export async function runInit(opts: InitOptions, io: Io): Promise<number> {
	const examplePath = path.resolve(io.cwd, opts.example);
	const exampleRel = toRelativePosix(io.cwd, examplePath);
	const raw = await io.readFile(examplePath);

	if (raw === null) {
		io.stderr(
			`error: example file not found: ${sanitizeText(exampleRel)}. Create one or pass --example <path>.\n`,
		);
		return 2;
	}

	const parsed = parseDotenv(raw, exampleRel);
	for (const entry of parsed.entries) {
		if (!IDENTIFIER_RE.test(entry.key)) {
			io.stderr(
				`notice: skipping non-identifier key ${sanitizeText(entry.key)} at ${sanitizeText(exampleRel)}:${entry.line}\n`,
			);
		}
	}

	const schema = inferSchema(parsed, raw);
	const defaultOut =
		opts.format === "json" ? "env.schema.json" : "env.schema.ts";
	const outPath = path.resolve(io.cwd, opts.out ?? defaultOut);
	const outRel = toRelativePosix(io.cwd, outPath);

	if (!opts.force) {
		const existing = await io.readFile(outPath);
		if (existing !== null) {
			io.stderr(
				`error: ${sanitizeText(outRel)} already exists. Pass --force to overwrite.\n`,
			);
			return 2;
		}
	}

	const content =
		opts.format === "json" ? renderSchemaJson(schema) : renderSchemaTs(schema);

	try {
		await io.writeFile(outPath, content);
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
	io.stderr(`next: run \`envguard check\` to validate your .env\n`);
	return 0;
}
