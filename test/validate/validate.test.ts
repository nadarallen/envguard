import { describe, expect, it } from "vitest";
import { parseDotenv } from "../../src/parse/dotenv.ts";
import { defineSchema, e } from "../../src/schema/builders.ts";
import { validate } from "../../src/validate/validate.ts";

describe("validate", () => {
	it("reports missing required variables as EG001", () => {
		const schema = defineSchema({ API_KEY: e.string() });
		const parsed = parseDotenv("", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(false);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG001",
			severity: "error",
			key: "API_KEY",
			file: ".env",
		});
	});

	it("applies defaults for absent keys", () => {
		const schema = defineSchema({ PORT: e.port().default(3000) });
		const parsed = parseDotenv("", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(true);
		expect(res.values.PORT).toBe(3000);
		expect(res.diagnostics).toEqual([]);
	});

	it("treats empty required values as EG004", () => {
		const schema = defineSchema({ A: e.string() });
		const parsed = parseDotenv("A=\n", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(false);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG004",
			severity: "error",
			key: "A",
			file: ".env",
			line: 1,
		});
	});

	it("treats empty values with default as absent and uses default", () => {
		const schema = defineSchema({
			PORT: e.port().default(3000),
			OPT: e.string().optional(),
		});
		const parsed = parseDotenv("PORT=\nOPT=\n", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(true);
		expect(res.values.PORT).toBe(3000);
		expect(res.values.OPT).toBeUndefined();
		expect(res.diagnostics).toEqual([]);
	});

	it("optional absent keys produce no diagnostics and undefined values", () => {
		const schema = defineSchema({ OPT: e.string().optional() });
		const parsed = parseDotenv("", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(true);
		expect(res.values.OPT).toBeUndefined();
		expect(res.diagnostics).toEqual([]);
	});

	it("reports invalid values with file and line", () => {
		const schema = defineSchema({ PORT: e.port() });
		const parsed = parseDotenv("\n\n\nPORT=80a\n", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(false);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG003",
			severity: "error",
			key: "PORT",
			file: ".env",
			line: 4,
		});
	});

	it("extra keys are warnings by default and errors when strict", () => {
		const schema = defineSchema({ PORT: e.port().default(3000) });
		const parsed = parseDotenv("EXTRA=hello\n", ".env");

		const warnRes = validate(schema, { kind: "file", parsed });
		expect(warnRes.ok).toBe(true);
		expect(warnRes.diagnostics).toHaveLength(1);
		expect(warnRes.diagnostics[0]).toMatchObject({
			code: "EG002",
			severity: "warning",
			key: "EXTRA",
			file: ".env",
			line: 1,
		});

		const strictRes = validate(
			schema,
			{ kind: "file", parsed },
			{ strict: true },
		);
		expect(strictRes.ok).toBe(false);
		expect(strictRes.diagnostics[0]).toMatchObject({
			code: "EG002",
			severity: "error",
			key: "EXTRA",
		});

		const strictSchema = defineSchema(
			{ PORT: e.port().default(3000) },
			{ strict: true },
		);
		const schemaStrictRes = validate(strictSchema, { kind: "file", parsed });
		expect(schemaStrictRes.ok).toBe(false);
		expect(schemaStrictRes.diagnostics[0]?.severity).toBe("error");
	});

	it("process sources skip extra-key checks", () => {
		const schema = defineSchema({ PORT: e.port().default(3000) });
		const res = validate(schema, {
			kind: "process",
			env: { PATH: "/bin", PORT: "8080", UNDEFINED_VAR: undefined },
		});

		expect(res.ok).toBe(true);
		expect(res.values.PORT).toBe(8080);
		expect(res.diagnostics).toEqual([]);
	});

	it("does not treat prototype properties like toString as present in process env", () => {
		const schema = defineSchema({ toString: e.string() });
		const res = validate(schema, { kind: "process", env: {} });

		expect(res.ok).toBe(false);
		expect(res.diagnostics[0]?.code).toBe("EG001");
	});

	it("includes parser diagnostics", () => {
		const schema = defineSchema({ A: e.string().optional() });
		const parsed = parseDotenv('A="unclosed\n', ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(false);
		expect(res.diagnostics.some((d) => d.code === "EG006")).toBe(true);
	});

	it("ok is false only when errors exist", () => {
		const schema = defineSchema({ A: e.string().default("x") });
		const parsed = parseDotenv("EXTRA=1\n", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.diagnostics.some((d) => d.severity === "warning")).toBe(true);
		expect(res.ok).toBe(true);
	});

	it("uses last value for duplicate keys", () => {
		const schema = defineSchema({ PORT: e.port() });
		const parsed = parseDotenv("PORT=80\nPORT=443\n", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(true);
		expect(res.values.PORT).toBe(443);
		expect(res.diagnostics.map((d) => d.code)).toEqual(["EG005"]);
	});

	it("handles schema with zero vars", () => {
		const schema = defineSchema({});
		const parsed = parseDotenv("", ".env");
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(true);
		expect(res.values).toEqual({});
		expect(res.diagnostics).toEqual([]);
	});

	it("never leaks secret values in diagnostics", () => {
		const secretVal = ["super", "secret", "value", "123"].join("-");
		const schema = defineSchema({
			API_PORT: e.port().secret(),
			EXTRA_SECRET: e.string().optional(),
		});
		const parsed = parseDotenv(
			`API_PORT=${secretVal}\nUNKNOWN=${secretVal}\n`,
			".env",
		);
		const res = validate(schema, { kind: "file", parsed });

		expect(res.ok).toBe(false);
		const serialized = JSON.stringify(res.diagnostics);
		expect(serialized).not.toContain(secretVal);
	});

	it("validates 1000 variables in under 200 ms", () => {
		const vars: Record<string, ReturnType<typeof e.int>> = {};
		const lines: string[] = [];
		for (let i = 0; i < 1000; i += 1) {
			const key = `VAR_${i}`;
			vars[key] = e.int();
			lines.push(`${key}=${i}`);
		}
		const schema = defineSchema(vars);
		const parsed = parseDotenv(lines.join("\n"), ".env");

		const start = performance.now();
		const res = validate(schema, { kind: "file", parsed });
		const elapsed = performance.now() - start;

		expect(res.ok).toBe(true);
		expect(elapsed).toBeLessThan(200);
	});
});
