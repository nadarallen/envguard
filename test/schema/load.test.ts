import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { findSchema, loadSchema } from "../../src/schema/load.ts";
import { SchemaError } from "../../src/schema/model.ts";

const FIXTURES = resolve("test/fixtures/schemas");
const INDEX_URL = pathToFileURL(resolve("src/index.ts")).href;

const tempDirs: string[] = [];

function makeTempDir(prefix = "envguard-load-test-"): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) rmSync(dir, { recursive: true, force: true });
	}
});

function runLoadInChild(
	schemaPath: string | undefined,
	cwd: string,
): { vars: Record<string, { default?: unknown; type: string }> } {
	const script = `
		import { loadSchema } from ${JSON.stringify(INDEX_URL)};
		const schema = await loadSchema(process.argv[1] || undefined, process.argv[2]);
		process.stdout.write(JSON.stringify(schema));
	`;
	const out = execFileSync(
		process.execPath,
		["--input-type=module", "-e", script, schemaPath ?? "", cwd],
		{ encoding: "utf8" },
	);
	return JSON.parse(out) as {
		vars: Record<string, { default?: unknown; type: string }>;
	};
}

describe("findSchema", () => {
	it("findSchema follows the discovery order", () => {
		const present = new Set([
			join("/project", "env.schema.json"),
			join("/project", "env.schema.ts"),
		]);
		expect(findSchema("/project", (p) => present.has(p))).toBe(
			join("/project", "env.schema.ts"),
		);

		const mtsAndJs = new Set([
			join("/project", "env.schema.js"),
			join("/project", "env.schema.mts"),
		]);
		expect(findSchema("/project", (p) => mtsAndJs.has(p))).toBe(
			join("/project", "env.schema.mts"),
		);
	});

	it("findSchema returns null when nothing exists", () => {
		expect(findSchema("/empty", () => false)).toBeNull();
	});
});

describe("loadSchema", () => {
	it("loads a JSON schema file", async () => {
		const schema = await loadSchema("env.schema.json", join(FIXTURES, "json"));
		expect(schema.options.strict).toBe(true);
		expect(schema.vars.PORT).toMatchObject({
			type: "port",
			required: true,
			default: 3000,
		});
		expect(schema.vars.HOST).toMatchObject({
			type: "string",
			required: false,
		});
	});

	it("loads an mjs schema that imports envguard without node_modules", () => {
		const dir = makeTempDir();
		cpSync(join(FIXTURES, "mjs/env.schema.mjs"), join(dir, "env.schema.mjs"));
		const schema = runLoadInChild("env.schema.mjs", dir);
		expect(schema.vars.PORT).toMatchObject({
			type: "port",
			default: 3000,
		});
	});

	it.runIf(process.features.typescript)(
		"loads a ts schema on supported Node",
		() => {
			const dir = makeTempDir();
			cpSync(join(FIXTURES, "ts/env.schema.ts"), join(dir, "env.schema.ts"));
			const schema = runLoadInChild(undefined, dir);
			expect(schema.vars.PORT).toMatchObject({
				type: "port",
				default: 8080,
			});
		},
	);

	it("wraps syntax errors in SchemaError with the file path", async () => {
		const brokenPath = join(FIXTURES, "json/broken.json");
		await expect(loadSchema(brokenPath)).rejects.toThrowError(SchemaError);
		await expect(loadSchema(brokenPath)).rejects.toThrowError(brokenPath);
	});

	it("rejects a module without a default export", async () => {
		const noDefaultPath = join(FIXTURES, "mjs/no-default.mjs");
		await expect(loadSchema(noDefaultPath)).rejects.toThrowError(SchemaError);
		await expect(loadSchema(noDefaultPath)).rejects.toThrowError(
			/default export/,
		);
	});

	it("resolves relative path with spaces and file: URL", async () => {
		const dir = makeTempDir("envguard space ");
		const sub = join(dir, "sub dir");
		mkdirSync(sub, { recursive: true });
		const filePath = join(sub, "my schema.json");
		writeFileSync(
			filePath,
			JSON.stringify({ vars: { APP_NAME: { type: "string" } } }),
		);

		const fromRel = await loadSchema("sub dir/my schema.json", dir);
		expect(fromRel.vars.APP_NAME?.type).toBe("string");

		const fromUrl = await loadSchema(pathToFileURL(filePath).href);
		expect(fromUrl.vars.APP_NAME?.type).toBe("string");
	});

	it("ignores a directory named env.schema.ts and throws when no schema exists", async () => {
		const dir = makeTempDir();
		mkdirSync(join(dir, "env.schema.ts"));
		await expect(loadSchema(undefined, dir)).rejects.toThrowError(SchemaError);
	});

	it("throws SchemaError when explicit schema path does not exist", async () => {
		const dir = makeTempDir();
		await expect(loadSchema("missing.json", dir)).rejects.toThrowError(
			SchemaError,
		);
	});
});
