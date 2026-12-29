import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileJsonSchema } from "./json.ts";
import { type Schema, SchemaError } from "./model.ts";
import { ensureResolveHook } from "./resolve-hook.ts";
import { validateSchema } from "./validate.ts";

export const SCHEMA_FILENAMES = [
	"env.schema.ts",
	"env.schema.mts",
	"env.schema.mjs",
	"env.schema.js",
	"env.schema.json",
] as const;

function isFile(filePath: string): boolean {
	try {
		return statSync(filePath).isFile();
	} catch {
		return false;
	}
}

export function findSchema(
	cwd: string,
	exists: (p: string) => boolean,
): string | null {
	for (const name of SCHEMA_FILENAMES) {
		const candidate = join(cwd, name);
		if (exists(candidate)) {
			return candidate;
		}
	}
	return null;
}

function isCompiledSchema(value: unknown): value is Schema {
	if (typeof value !== "object" || value === null) return false;
	const obj = value as Record<string, unknown>;
	if (typeof obj.vars !== "object" || obj.vars === null) return false;
	if (typeof obj.options !== "object" || obj.options === null) return false;
	const opts = obj.options as Record<string, unknown>;
	if (typeof opts.strict !== "boolean") return false;
	for (const key of Object.keys(obj.vars)) {
		const spec = (obj.vars as Record<string, unknown>)[key];
		if (typeof spec !== "object" || spec === null) return false;
		const s = spec as Record<string, unknown>;
		if (typeof s.type !== "string" || typeof s.required !== "boolean") {
			return false;
		}
	}
	return true;
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

function isTsUnsupportedError(err: unknown, ext: string): boolean {
	if (ext !== ".ts" && ext !== ".mts") return false;
	if (!process.features.typescript) return true;
	const code = (err as { code?: unknown } | null)?.code;
	return code === "ERR_UNKNOWN_FILE_EXTENSION";
}

export async function loadSchema(
	path?: string,
	cwd: string = process.cwd(),
): Promise<Schema> {
	let resolvedPath: string;
	if (path !== undefined) {
		let rawPath: string;
		if (path.startsWith("file:")) {
			try {
				rawPath = fileURLToPath(path);
			} catch (err) {
				throw new SchemaError(
					`${path}: Invalid file URL: ${errorMessage(err)}`,
					path,
					{ cause: err },
				);
			}
		} else {
			rawPath = path;
		}
		resolvedPath = resolve(cwd, rawPath);
		if (!isFile(resolvedPath)) {
			throw new SchemaError(
				`Schema file not found: ${resolvedPath}`,
				resolvedPath,
			);
		}
	} else {
		const found = findSchema(cwd, isFile);
		if (found === null) {
			throw new SchemaError(
				`No schema file found in ${cwd} (looked for ${SCHEMA_FILENAMES.join(", ")})`,
			);
		}
		resolvedPath = found;
	}

	const ext = extname(resolvedPath).toLowerCase();
	if (ext === ".json") {
		let text: string;
		try {
			text = await readFile(resolvedPath, "utf8");
		} catch (err) {
			throw new SchemaError(
				`${resolvedPath}: Failed to read schema: ${errorMessage(err)}`,
				resolvedPath,
				{ cause: err },
			);
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch (err) {
			throw new SchemaError(
				`${resolvedPath}: Invalid JSON: ${errorMessage(err)}`,
				resolvedPath,
				{ cause: err },
			);
		}
		try {
			return compileJsonSchema(parsed);
		} catch (err) {
			if (err instanceof SchemaError) {
				throw new SchemaError(`${resolvedPath}: ${err.message}`, resolvedPath, {
					cause: err,
				});
			}
			throw err;
		}
	}

	ensureResolveHook();
	let mod: Record<string, unknown>;
	try {
		mod = (await import(pathToFileURL(resolvedPath).href)) as Record<
			string,
			unknown
		>;
	} catch (err) {
		if (isTsUnsupportedError(err, ext)) {
			throw new SchemaError(
				`${resolvedPath}: TypeScript schemas require Node >= 22.18 with type stripping; use env.schema.mjs/.json or run with node --import tsx`,
				resolvedPath,
				{ cause: err },
			);
		}
		const hint =
			ext === ".ts" &&
			/import statement outside a module/.test(errorMessage(err))
				? ` (package.json says "type": "commonjs"; rename the file to env.schema.mts)`
				: "";
		throw new SchemaError(
			`${resolvedPath}: Failed to load schema: ${errorMessage(err)}${hint}`,
			resolvedPath,
			{ cause: err },
		);
	}

	if (!("default" in mod) || mod.default === undefined) {
		throw new SchemaError(
			`${resolvedPath}: Schema module must have a default export`,
			resolvedPath,
		);
	}

	if (isCompiledSchema(mod.default)) {
		return validateSchema(mod.default, resolvedPath);
	}

	try {
		return compileJsonSchema(mod.default);
	} catch (err) {
		if (err instanceof SchemaError) {
			throw new SchemaError(`${resolvedPath}: ${err.message}`, resolvedPath, {
				cause: err,
			});
		}
		throw err;
	}
}
