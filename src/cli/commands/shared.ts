import * as path from "node:path";
import type { Diagnostic } from "../../report/diagnostic.ts";
import { compileJsonSchema } from "../../schema/json.ts";
import { loadSchema } from "../../schema/load.ts";
import { type Schema, SchemaError } from "../../schema/model.ts";
import type { Io } from "../io.ts";

export function toRelativePosix(cwd: string, targetPath: string): string {
	const rel = path.relative(cwd, targetPath);
	return rel.split(path.sep).join("/");
}

/**
 * GitHub places an annotation by the path from the top of the checkout, but
 * reports name files from the working directory. Paths of EG022 come from git
 * and are complete already.
 */
export function withAnnotationPaths(
	diagnostics: readonly Diagnostic[],
	io: Io,
): Diagnostic[] {
	const workspace = io.env.GITHUB_WORKSPACE;
	const prefix = workspace ? toRelativePosix(workspace, io.cwd) : "";
	if (prefix === "" || prefix.startsWith("..") || path.isAbsolute(prefix)) {
		return [...diagnostics];
	}
	return diagnostics.map((d) =>
		d.file === undefined || d.code === "EG022"
			? d
			: { ...d, file: path.posix.join(prefix, d.file) },
	);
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
