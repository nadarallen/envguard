import * as path from "node:path";
import { compileJsonSchema } from "../../schema/json.ts";
import { loadSchema } from "../../schema/load.ts";
import { type Schema, SchemaError } from "../../schema/model.ts";
import type { Io } from "../io.ts";

export function toRelativePosix(cwd: string, targetPath: string): string {
	const rel = path.relative(cwd, targetPath);
	return rel.split(path.sep).join("/");
}

export async function resolveAndLoadSchema(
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
