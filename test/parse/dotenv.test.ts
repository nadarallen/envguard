import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseDotenv } from "../../src/parse/dotenv.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("parseDotenv", () => {
	it("parses simple KEY=VALUE pairs with line numbers", () => {
		const res = parseDotenv("A=1\nB=two\nC=three\n");
		expect(res.file).toBe(".env");
		expect(res.diagnostics).toEqual([]);
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 1,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "B",
				value: "two",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "C",
				value: "three",
				line: 3,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("skips blank lines and full-line comments", () => {
		const res = parseDotenv("\n# comment\n  # indented\nA=1\n\nB=2\n");
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 4,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "B",
				value: "2",
				line: 6,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("accepts export prefix", () => {
		const res = parseDotenv("export A=1\nexport=2\nexportA=3\n");
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 1,
				column: 8,
				quoted: "none",
				allow: false,
			},
			{
				key: "export",
				value: "2",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "exportA",
				value: "3",
				line: 3,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("trims unquoted values and strips inline comments", () => {
		const res = parseDotenv("A = hello  # note\n");
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "hello",
				line: 1,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("keeps hash inside unquoted value without preceding space", () => {
		const res = parseDotenv("A=abc#def\n");
		expect(res.entries[0]?.value).toBe("abc#def");
	});

	it("single quotes are literal", () => {
		const res = parseDotenv("A='x\\ny # z'\n");
		expect(res.entries[0]).toEqual({
			key: "A",
			value: "x\\ny # z",
			line: 1,
			column: 1,
			quoted: "single",
			allow: false,
		});
	});

	it("double quotes process escapes", () => {
		const res = parseDotenv('A="a\\nb\\t\\"c\\"\\\\d\\xe"\n');
		expect(res.entries[0]).toEqual({
			key: "A",
			value: 'a\nb\t"c"\\d\\xe',
			line: 1,
			column: 1,
			quoted: "double",
			allow: false,
		});
	});

	it("double-quoted values may span lines", () => {
		const res = parseDotenv('A="line1\nline2\r\nline3"\nB=after\n');
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "line1\nline2\nline3",
				line: 1,
				column: 1,
				quoted: "double",
				allow: false,
			},
			{
				key: "B",
				value: "after",
				line: 4,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("backtick quotes are literal", () => {
		const res = parseDotenv('A=`it\'s "x"`\n');
		expect(res.entries[0]).toEqual({
			key: "A",
			value: 'it\'s "x"',
			line: 1,
			column: 1,
			quoted: "backtick",
			allow: false,
		});
	});

	it("handles CRLF and BOM", () => {
		const res = parseDotenv("\uFEFFA=1\r\nB=2\r\n");
		expect(res.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 1,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "B",
				value: "2",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("empty value is an empty string", () => {
		const res = parseDotenv('A=\nB=""\nC= # comment\n');
		expect(res.entries.map((e) => e.value)).toEqual(["", "", ""]);
	});

	it("marks envguard-allow lines", () => {
		const res = parseDotenv(
			'A=xyz # envguard-allow\nB="xyz # envguard-allow"\nC="xyz" # envguard-allow\n',
		);
		expect(res.entries.map((e) => e.allow)).toEqual([true, false, true]);
	});

	it("handles edge cases: no trailing newline, equals in value, dots/dashes, tabs", () => {
		const res = parseDotenv("\tmy.key-1\t=\tb=c");
		expect(res.entries).toEqual([
			{
				key: "my.key-1",
				value: "b=c",
				line: 1,
				column: 2,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("parses fixture file", () => {
		const fixture = readFileSync(
			join(__dirname, "../fixtures/parse/basic.env"),
			"utf8",
		);
		const res = parseDotenv(fixture, "basic.env");
		expect(res.file).toBe("basic.env");
		expect(res.entries).toHaveLength(2);
		expect(res.entries[1]?.allow).toBe(true);
	});

	it("handles 1 MB of quotes or hashes in linear time", () => {
		const multilineValue = Array.from({ length: 1000 }, () =>
			"x".repeat(1000),
		).join("\n");
		const big = `A="${multilineValue}"\n# ${"#".repeat(1_000_000)}\nB=1\n`;
		const start = performance.now();
		const res = parseDotenv(big);
		const elapsed = performance.now() - start;
		expect(res.entries).toHaveLength(2);
		expect(elapsed).toBeLessThan(1000);
	});

	it("treats lone CR as a line break everywhere", () => {
		expect(parseDotenv("A=1\rB=2").entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 1,
				column: 1,
				quoted: "none",
				allow: false,
			},
			{
				key: "B",
				value: "2",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);

		expect(parseDotenv("\r")).toEqual({
			file: ".env",
			entries: [],
			diagnostics: [],
		});

		const mixed = parseDotenv("\r\r\n\rA=1");
		expect(mixed.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 4,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);

		const commented = parseDotenv("# c\rA=1");
		expect(commented.entries).toEqual([
			{
				key: "A",
				value: "1",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);

		const quoted = parseDotenv('A="x\ry"\rB=1');
		expect(quoted.entries).toEqual([
			{
				key: "A",
				value: "x\ry",
				line: 1,
				column: 1,
				quoted: "double",
				allow: false,
			},
			{
				key: "B",
				value: "1",
				line: 3,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);

		const unterminatedDouble = parseDotenv('A="x\rB=1');
		expect(unterminatedDouble.diagnostics).toHaveLength(1);
		expect(unterminatedDouble.diagnostics[0]?.line).toBe(1);
		expect(unterminatedDouble.entries).toEqual([
			{
				key: "B",
				value: "1",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);

		const unterminatedSingle = parseDotenv("A='x\rB=1");
		expect(unterminatedSingle.diagnostics).toHaveLength(1);
		expect(unterminatedSingle.diagnostics[0]?.line).toBe(1);
		expect(unterminatedSingle.entries).toEqual([
			{
				key: "B",
				value: "1",
				line: 2,
				column: 1,
				quoted: "none",
				allow: false,
			},
		]);
	});

	it("terminates on all short strings over parser-significant characters", () => {
		const chars = ["A", "=", '"', "'", "#", "\\", " ", "\r", "\n"];
		const start = performance.now();
		let count = 0;

		function visit(prefix: string, depth: number): void {
			parseDotenv(prefix);
			count++;
			if (depth === 5) return;
			for (const ch of chars) {
				visit(prefix + ch, depth + 1);
			}
		}

		visit("", 0);
		const elapsed = performance.now() - start;
		expect(count).toBe(66430);
		expect(elapsed).toBeLessThan(2000);
	});
});
