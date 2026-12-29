import { describe, expect, it } from "vitest";
import { checkDrift } from "../../src/drift/drift.ts";
import { parseDotenv } from "../../src/parse/dotenv.ts";
import { defineSchema, e } from "../../src/schema/builders.ts";

describe("checkDrift", () => {
	const schema = defineSchema({
		PORT: e.port(),
		HOST: e.string(),
	});

	it("returns nothing when no example is provided", () => {
		const env = parseDotenv("PORT=3000\nEXTRA=1\n", ".env");
		expect(checkDrift({ schema, env })).toEqual([]);
	});

	it("reports schema keys missing from the example", () => {
		const example = parseDotenv("PORT=3000\n", ".env.example");
		const diags = checkDrift({ schema, example });
		expect(diags).toHaveLength(1);
		expect(diags[0]).toMatchObject({
			code: "EG010",
			severity: "warning",
			key: "HOST",
			file: ".env.example",
			line: 1,
		});
		expect(diags[0]?.hint).toBeTruthy();
	});

	it("reports one EG010 per schema key at line 1 for an empty example", () => {
		const example = parseDotenv("", ".env.example");
		const diags = checkDrift({ schema, example });
		expect(diags).toHaveLength(2);
		expect(diags.map((d) => d.key)).toEqual(["PORT", "HOST"]);
		for (const d of diags) {
			expect(d.code).toBe("EG010");
			expect(d.file).toBe(".env.example");
			expect(d.line).toBe(1);
		}
	});

	it("reports example keys unknown to the schema with their line", () => {
		const example = parseDotenv(
			"PORT=3000\nHOST=localhost\nUNKNOWN_KEY=foo\n",
			".env.example",
		);
		const diags = checkDrift({ schema, example });
		expect(diags).toHaveLength(1);
		expect(diags[0]).toMatchObject({
			code: "EG011",
			severity: "warning",
			key: "UNKNOWN_KEY",
			file: ".env.example",
			line: 3,
		});
		expect(diags[0]?.hint).toBeTruthy();
	});

	it("reports env keys not documented in the example", () => {
		const example = parseDotenv("PORT=3000\nHOST=localhost\n", ".env.example");
		const env = parseDotenv(
			"PORT=3000\nHOST=localhost\nSECRET_FLAG=true\n",
			".env",
		);
		const diags = checkDrift({ schema, example, env });
		expect(diags).toHaveLength(1);
		expect(diags[0]).toMatchObject({
			code: "EG012",
			severity: "warning",
			key: "SECRET_FLAG",
			file: ".env",
			line: 3,
		});
		expect(diags[0]?.hint).toBeTruthy();
	});

	it("returns nothing when all three agree", () => {
		const example = parseDotenv("PORT=3000\nHOST=localhost\n", ".env.example");
		const env = parseDotenv("PORT=8080\nHOST=0.0.0.0\n", ".env");
		expect(checkDrift({ schema, example, env })).toEqual([]);
	});

	it("skips env-vs-example drift for process sources", () => {
		const example = parseDotenv("PORT=3000\nHOST=localhost\n", ".env.example");
		const processEnv: Record<string, string | undefined> = {
			PORT: "3000",
			HOST: "localhost",
			PATH: "/usr/bin",
			HOME: "/home/user",
		};
		expect(checkDrift({ schema, example, env: processEnv })).toEqual([]);
	});

	it("results are deterministic", () => {
		const example = parseDotenv("PORT=3000\nEXTRA_EX=1\n", ".env.example");
		const env = parseDotenv("PORT=3000\nEXTRA_ENV=2\n", ".env");
		const first = checkDrift({ schema, example, env });
		const second = checkDrift({ schema, example, env });
		expect(first).toEqual(second);
		expect(first.length).toBeGreaterThan(1);
		// Sorted by file, line, code
		for (let i = 1; i < first.length; i++) {
			const prev = first[i - 1];
			const curr = first[i];
			const prevFile = prev?.file ?? "";
			const currFile = curr?.file ?? "";
			expect(prevFile <= currFile).toBe(true);
		}
	});

	it("counts duplicate keys in example once at their last line", () => {
		const example = parseDotenv(
			"PORT=3000\nHOST=localhost\nDUP=one\nDUP=two\n",
			".env.example",
		);
		const diags = checkDrift({ schema, example });
		expect(diags).toHaveLength(1);
		expect(diags[0]).toMatchObject({
			code: "EG011",
			key: "DUP",
			line: 4,
		});
	});

	it("treats keys differing only by case as different keys", () => {
		const example = parseDotenv("port=3000\nHOST=localhost\n", ".env.example");
		const diags = checkDrift({ schema, example });
		expect(diags.map((d) => [d.code, d.key])).toEqual([
			["EG010", "PORT"],
			["EG011", "port"],
		]);
	});

	it("handles prototype-like keys such as constructor safely", () => {
		const example = parseDotenv(
			"PORT=3000\nHOST=localhost\nconstructor=evil\n",
			".env.example",
		);
		const diags = checkDrift({ schema, example });
		expect(diags).toHaveLength(1);
		expect(diags[0]).toMatchObject({
			code: "EG011",
			key: "constructor",
			line: 3,
		});
	});
});
