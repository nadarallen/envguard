import { describe, expect, it } from "vitest";
import { lastValue, parseDotenv } from "../../src/parse/dotenv.ts";

describe("parseDotenv errors and duplicates", () => {
	it("reports a line without equals as EG006", () => {
		const res = parseDotenv("JUSTAKEY");
		expect(res.entries).toEqual([]);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG006",
			severity: "error",
			line: 1,
			column: 1,
		});
		expect(res.diagnostics[0]?.message).not.toContain("JUSTAKEY");
	});

	it("reports an invalid key as EG006", () => {
		const res = parseDotenv("1ABC=x");
		expect(res.entries).toEqual([]);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG006",
			severity: "error",
			line: 1,
			column: 1,
		});
	});

	it("reports an unterminated double quote and keeps parsing", () => {
		const res = parseDotenv('A="abc\nB=2');
		expect(res.entries).toEqual([
			{
				key: "B",
				value: "2",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG006",
			severity: "error",
			line: 1,
			key: "A",
		});
	});

	it("reports duplicate keys as EG005 warnings", () => {
		const res = parseDotenv("A=1\nA=2");
		expect(res.entries).toHaveLength(2);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG005",
			severity: "warning",
			line: 2,
			key: "A",
		});
		expect(res.diagnostics[0]?.message).toContain("line 1");
	});

	it("lastValue returns the last occurrence", () => {
		const res = parseDotenv("A=1\nA=2");
		expect(lastValue(res, "A")).toBe("2");
		expect(lastValue(res, "MISSING")).toBeUndefined();
	});

	it("rejects lines longer than 64 KiB", () => {
		const longVal = "x".repeat(65_537);
		const start = performance.now();
		const res = parseDotenv(`A=${longVal}\nB=ok`);
		const elapsed = performance.now() - start;

		expect(elapsed).toBeLessThan(1000);
		expect(res.entries).toHaveLength(1);
		expect(res.entries[0]?.key).toBe("B");
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG006",
			severity: "error",
			line: 1,
		});
	});

	it("reports three duplicates as two EG005 warnings", () => {
		const res = parseDotenv("A=1\nA=2\nA=3");
		expect(res.entries).toHaveLength(3);
		expect(res.diagnostics).toHaveLength(2);
		expect(res.diagnostics[0]?.line).toBe(2);
		expect(res.diagnostics[1]?.line).toBe(3);
	});

	it("does not count a failed parse as the first occurrence for duplicates", () => {
		const res = parseDotenv('A="unterminated\nA=valid');
		expect(res.entries).toHaveLength(1);
		expect(res.entries[0]?.value).toBe("valid");
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]?.code).toBe("EG006");
	});

	it("reports text after a closing quote as EG006 with no entry", () => {
		const res = parseDotenv('A="b"c\nB=2');
		expect(res.entries).toHaveLength(1);
		expect(res.entries[0]?.key).toBe("B");
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG006",
			severity: "error",
			line: 1,
			key: "A",
		});
	});

	it("handles 50,000 lines with unterminated quotes in linear time", () => {
		const lines = Array.from(
			{ length: 50_000 },
			(_, idx) => `K${idx}="open`,
		).join("\n");
		const start = performance.now();
		const res = parseDotenv(lines);
		const elapsed = performance.now() - start;

		expect(elapsed).toBeLessThan(1000);
		expect(res.entries).toHaveLength(0);
		expect(res.diagnostics).toHaveLength(25_000);
	});

	it("handles Object.prototype keys like constructor and __proto__ safely", () => {
		const res = parseDotenv("constructor=1\n__proto__=2\nconstructor=3");
		expect(res.entries).toHaveLength(3);
		expect(res.diagnostics).toHaveLength(1);
		expect(res.diagnostics[0]).toMatchObject({
			code: "EG005",
			key: "constructor",
			line: 3,
		});
		expect(lastValue(res, "constructor")).toBe("3");
		expect(lastValue(res, "__proto__")).toBe("2");
	});
});
