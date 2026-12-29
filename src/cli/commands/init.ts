import * as path from "node:path";
import {
	inferSchema,
	isAcceptedSchemaKey,
	renderSchemaJson,
	renderSchemaTs,
} from "../../init/infer.ts";
import { parseDotenv } from "../../parse/dotenv.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { SCHEMA_FILENAMES } from "../../schema/load.ts";
import type { Io } from "../io.ts";
import { toRelativePosix } from "./shared.ts";

export interface InitOptions {
	example: string;
	format: "ts" | "json";
	out?: string;
	force: boolean;
}

/** True when the nearest package.json makes Node.js read `.ts` files as CommonJS. */
async function isCommonJsProject(io: Io): Promise<boolean> {
	let dir = io.cwd;
	for (;;) {
		const text = await io.readFile(path.join(dir, "package.json"));
		if (text !== null) {
			try {
				return (JSON.parse(text) as { type?: unknown }).type === "commonjs";
			} catch {
				return false;
			}
		}
		const parent = path.dirname(dir);
		if (parent === dir) return false;
		dir = parent;
	}
}

async function defaultSchemaName(
	format: "ts" | "json",
	io: Io,
): Promise<string> {
	if (format === "json") return "env.schema.json";
	return (await isCommonJsProject(io)) ? "env.schema.mts" : "env.schema.ts";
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
		if (!isAcceptedSchemaKey(entry.key)) {
			io.stderr(
				`notice: skipping non-identifier key ${sanitizeText(entry.key)} at ${sanitizeText(exampleRel)}:${entry.line}\n`,
			);
		}
	}

	const schema = inferSchema(parsed, raw, (line) => {
		io.stderr(
			`notice: comment at ${sanitizeText(exampleRel)}:${line} not used as a description\n`,
		);
	});
	const outPath = path.resolve(
		io.cwd,
		opts.out ?? (await defaultSchemaName(opts.format, io)),
	);
	const outRel = toRelativePosix(io.cwd, outPath);

	if (!opts.force) {
		// Not following links: a dangling one would create a file somewhere else.
		if ((await io.fileKind(outPath)) !== "missing") {
			io.stderr(
				`error: ${sanitizeText(outRel)} already exists. Pass --force to overwrite.\n`,
			);
			return 2;
		}
		// A second schema would silently replace the first one or be ignored.
		for (const name of opts.out === undefined ? SCHEMA_FILENAMES : []) {
			if ((await io.fileKind(path.resolve(io.cwd, name))) !== "missing") {
				io.stderr(
					`error: this folder already has a schema, ${name}. Pass --force or --out <path> to write another one.\n`,
				);
				return 2;
			}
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
	if (opts.out === undefined) {
		// With --force another schema may be there, and the first name wins.
		for (const name of SCHEMA_FILENAMES) {
			if (name === outRel) break;
			if ((await io.fileKind(path.resolve(io.cwd, name))) !== "missing") {
				io.stderr(
					`warning: ${name} is still there and is used instead of ${sanitizeText(outRel)}. Delete it to use the new file.\n`,
				);
				break;
			}
		}
	}
	io.stderr(`next: run \`envguard check\` to validate your .env\n`);
	return 0;
}
