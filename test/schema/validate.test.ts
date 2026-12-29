import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	compileJsonSchema,
	defineSchema,
	e,
	loadSchema,
	type Schema,
	SchemaError,
} from "../../src/index.ts";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "envguard-validate-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(async () => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir !== undefined) {
			await rm(dir, { recursive: true, force: true });
		}
	}
});

interface TableCase {
	name: string;
	json: Record<string, unknown>;
	build?: () => Schema;
	valid: boolean;
}

const CASES: TableCase[] = [
	{
		name: "valid string/int/port/url/enum/json",
		json: {
			vars: {
				HOST: { type: "string", min: 0, max: 10, default: "localhost" },
				PORT: { type: "port", min: 1, max: 65535, default: 3000 },
				API: { type: "url", protocols: ["https:"], default: "https://a.com" },
				MODE: { type: "enum", values: ["a", "b"], default: "a" },
				CFG: { type: "json", default: null },
			},
		},
		build: () =>
			defineSchema({
				HOST: e.string().min(0).max(10).default("localhost"),
				PORT: e.port().min(1).max(65535).default(3000),
				API: e.url({ protocols: ["https:"] }).default("https://a.com"),
				MODE: e.enum(["a", "b"]).default("a"),
				CFG: e.json().default(null),
			}),
		valid: true,
	},
	{
		name: "string default for int is coerced",
		json: { vars: { N: { type: "int", default: "3000" } } },
		build: () =>
			defineSchema({ N: e.int().default("3000" as unknown as number) }),
		valid: true,
	},
	{
		name: "string default for boolean is rejected",
		json: { vars: { B: { type: "boolean", default: "true" } } },
		build: () =>
			defineSchema({ B: e.boolean().default("true" as unknown as boolean) }),
		valid: false,
	},
	{
		name: "negative min on string is rejected",
		json: { vars: { S: { type: "string", min: -1 } } },
		build: () => defineSchema({ S: e.string().min(-1) }),
		valid: false,
	},
	{
		name: "fractional max on url is rejected",
		json: { vars: { U: { type: "url", max: 1.5 } } },
		build: () => defineSchema({ U: e.url().max(1.5) }),
		valid: false,
	},
	{
		name: "port min below 1 is rejected",
		json: { vars: { P: { type: "port", min: 0 } } },
		build: () => defineSchema({ P: e.port().min(0) }),
		valid: false,
	},
	{
		name: "port max above 65535 is rejected",
		json: { vars: { P: { type: "port", max: 65536 } } },
		build: () => defineSchema({ P: e.port().max(65536) }),
		valid: false,
	},
	{
		name: "empty protocol after stripping colon is rejected",
		json: { vars: { U: { type: "url", protocols: [":"] } } },
		build: () => defineSchema({ U: e.url({ protocols: [":"] }) }),
		valid: false,
	},
	{
		name: "min > max is rejected",
		json: { vars: { N: { type: "int", min: 10, max: 5 } } },
		build: () => defineSchema({ N: e.int().min(10).max(5) }),
		valid: false,
	},
	{
		name: "values on non-enum is rejected",
		json: { vars: { S: { type: "string", values: ["a"] } } },
		valid: false,
	},
	{
		name: "protocols on non-url is rejected",
		json: { vars: { S: { type: "string", protocols: ["https"] } } },
		valid: false,
	},
];

describe("unified schema validation", () => {
	it.each(CASES)("$name across json, builder, and mjs", async (tc) => {
		const dir = await makeTempDir();
		const mjsPath = join(dir, "env.schema.mjs");
		await writeFile(
			mjsPath,
			`export default ${JSON.stringify(tc.json)};\n`,
			"utf8",
		);

		if (tc.valid) {
			const fromJson = compileJsonSchema(tc.json);
			const fromMjs = await loadSchema(mjsPath);
			expect(fromMjs).toEqual(fromJson);
			if (tc.build) {
				expect(tc.build()).toEqual(fromJson);
			}
		} else {
			expect(() => compileJsonSchema(tc.json)).toThrowError(SchemaError);
			await expect(loadSchema(mjsPath)).rejects.toThrowError(SchemaError);
			if (tc.build) {
				expect(() => tc.build?.()).toThrowError(SchemaError);
			}
		}
	});

	it("throws SchemaError on malformed file: URLs", async () => {
		await expect(loadSchema("file://invalid")).rejects.toThrowError(
			SchemaError,
		);
		await expect(loadSchema("file:///a%2Fb")).rejects.toThrowError(SchemaError);
	});

	it("deep-clones json defaults and preserves null", () => {
		const original = { nested: { count: 1 } };
		const s = defineSchema({
			CFG: e.json<{ nested: { count: number } }>().default(original),
			NULL_CFG: e.json<null>().default(null),
		});
		original.nested.count = 999;
		expect(s.vars.CFG?.default).toEqual({ nested: { count: 1 } });
		expect(s.vars.NULL_CFG?.default).toBeNull();
		expect(s.vars.NULL_CFG?.required).toBe(true);
	});

	it("rejects non-JSON values in json.default()", () => {
		class Custom {}
		const cycle: Record<string, unknown> = {};
		cycle.self = cycle;

		expect(() => defineSchema({ A: e.json().default(undefined) })).toThrowError(
			SchemaError,
		);
		expect(() => defineSchema({ A: e.json().default(() => 1) })).toThrowError(
			SchemaError,
		);
		expect(() =>
			defineSchema({ A: e.json().default(Number.NaN) }),
		).toThrowError(SchemaError);
		expect(() => defineSchema({ A: e.json().default(cycle) })).toThrowError(
			SchemaError,
		);
		expect(() =>
			defineSchema({ A: e.json().default(new Custom()) }),
		).toThrowError(SchemaError);
	});

	it("produces identical specs for .default(v).optional() and .optional().default(v)", () => {
		const s = defineSchema({
			A: e.string().default("x").optional(),
			B: e.string().optional().default("x"),
		});
		expect(s.vars.A).toEqual(s.vars.B);
		expect(s.vars.A?.required).toBe(true);
	});

	it("validates compiled-looking default exports from .mjs files", async () => {
		const dir = await makeTempDir();
		const badUnknown = join(dir, "bad-unknown.mjs");
		await writeFile(
			badUnknown,
			`export default { vars: { A: { type: "string", required: true, secret: false, extra: 1 } }, options: { strict: false } };\n`,
			"utf8",
		);
		await expect(loadSchema(badUnknown)).rejects.toThrowError(SchemaError);

		const badAccessor = join(dir, "bad-accessor.mjs");
		await writeFile(
			badAccessor,
			`export default { vars: { A: { type: "string", required: true, secret: false, get default() { return "x"; } } }, options: { strict: false } };\n`,
			"utf8",
		);
		await expect(loadSchema(badAccessor)).rejects.toThrowError(SchemaError);
	});

	it("matches coerce verdicts for defaults and file values", async () => {
		const { coerce } = await import("../../src/validate/formats.ts");
		const cases: Array<{
			name: string;
			spec: Record<string, unknown>;
			raw: string;
			valid: boolean;
		}> = [
			{
				name: "pattern a|b with ab",
				spec: { type: "string", pattern: "a|b" },
				raw: "ab",
				valid: false,
			},
			{
				name: "pattern a|b with xa",
				spec: { type: "string", pattern: "a|b" },
				raw: "xa",
				valid: false,
			},
			{
				name: "emoji with max 1",
				spec: { type: "string", max: 1 },
				raw: "😀",
				valid: true,
			},
			{
				name: "unsafe integer 9007199254740993",
				spec: { type: "int" },
				raw: "9007199254740993",
				valid: false,
			},
			{
				name: "port 0",
				spec: { type: "port" },
				raw: "0",
				valid: false,
			},
			{
				name: "port 65536",
				spec: { type: "port" },
				raw: "65536",
				valid: false,
			},
			{
				name: "protocol not in list",
				spec: { type: "url", protocols: ["https"] },
				raw: "ftp://example.com",
				valid: false,
			},
		];

		for (const c of cases) {
			const coerced = coerce(
				{ required: true, secret: false, ...c.spec } as never,
				c.raw,
			);
			expect(coerced.ok, `${c.name} (coerce)`).toBe(c.valid);
			if (c.valid) {
				const compiled = compileJsonSchema({
					vars: { V: { ...c.spec, default: c.raw } },
				});
				expect(compiled.vars.V?.default, `${c.name} (default)`).toBeDefined();
			} else {
				expect(
					() =>
						compileJsonSchema({
							vars: { V: { ...c.spec, default: c.raw } },
						}),
					`${c.name} (default)`,
				).toThrowError(SchemaError);
			}
		}
	});

	it("never leaks secret value, default, or length in any message", async () => {
		const { coerce } = await import("../../src/validate/formats.ts");
		const secretCases: Array<{
			name: string;
			spec: Record<string, unknown>;
			badValue: string;
			badDefault: unknown;
		}> = [
			{
				name: "string pattern",
				spec: { type: "string", pattern: "^ok$" },
				badValue: "secret-bad-val",
				badDefault: "secret-bad-def",
			},
			{
				name: "string min/max",
				spec: { type: "string", min: 20, max: 30 },
				badValue: "shortsec",
				badDefault: "shortdef",
			},
			{
				name: "int",
				spec: { type: "int", min: 10 },
				badValue: "notint77",
				badDefault: 5,
			},
			{
				name: "number",
				spec: { type: "number", max: 5 },
				badValue: "notnum88",
				badDefault: 99,
			},
			{
				name: "boolean",
				spec: { type: "boolean" },
				badValue: "notbool9",
				badDefault: "notbool0",
			},
			{
				name: "url",
				spec: { type: "url", protocols: ["https"], min: 30 },
				badValue: "http://bad-secret-url.test",
				badDefault: "http://bad-secret-def.test",
			},
			{
				name: "port",
				spec: { type: "port", min: 1000 },
				badValue: "999",
				badDefault: 80,
			},
			{
				name: "email",
				spec: { type: "email", min: 30 },
				badValue: "bad-secret-email",
				badDefault: "bad-secret-def",
			},
			{
				name: "enum",
				spec: { type: "enum", values: ["a", "b"] },
				badValue: "secret-enum-val",
				badDefault: "secret-enum-def",
			},
			{
				name: "json",
				spec: { type: "json" },
				badValue: "{bad-secret-json",
				badDefault: () => "bad",
			},
		];

		for (const c of secretCases) {
			const res = coerce(
				{ required: true, secret: true, ...c.spec } as never,
				c.badValue,
			);
			expect(res.ok, `${c.name} coerce`).toBe(false);
			if (!res.ok) {
				expect(res.reason).not.toContain(c.badValue);
				expect(res.reason).not.toContain(`${c.badValue.length}`);
			}

			let errMsg = "";
			try {
				compileJsonSchema({
					vars: { V: { ...c.spec, secret: true, default: c.badDefault } },
				});
			} catch (err) {
				errMsg = err instanceof Error ? err.message : String(err);
			}
			expect(errMsg, `${c.name} default`).not.toBe("");
			if (typeof c.badDefault === "string") {
				expect(errMsg).not.toContain(c.badDefault);
				expect(errMsg).not.toContain(`${c.badDefault.length}`);
			} else if (typeof c.badDefault === "number") {
				expect(errMsg).not.toContain(String(c.badDefault));
			}
		}
	});
});
