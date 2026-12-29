import { describe, expect, it } from "vitest";
import { type Diagnostic, diag } from "../../src/report/diagnostic.ts";
import { formatGithub } from "../../src/report/github.ts";
import { formatJson } from "../../src/report/json.ts";
import { redact } from "../../src/report/redact.ts";
import { formatText } from "../../src/report/text.ts";

const sampleDiagnostics: Diagnostic[] = [
	diag("EG003", "PORT must be an integer between 1 and 65535", {
		file: ".env",
		line: 3,
		column: 1,
		key: "PORT",
		hint: "Set PORT=3000",
	}),
	diag("EG001", "Missing required variable DATABASE_URL", {
		file: ".env",
		line: 1,
		column: 1,
		key: "DATABASE_URL",
	}),
	diag("EG010", "Example file is missing key REDIS_URL", {
		file: ".env.example",
		line: 2,
		column: 1,
		key: "REDIS_URL",
	}),
];

describe("reporters", () => {
	it("text output groups by file and ends with a summary", () => {
		const out = formatText(sampleDiagnostics, { color: false });
		expect(out).toContain(".env\n");
		expect(out).toContain(".env.example\n");
		expect(out).toContain("1:1  ✖ error    EG001  DATABASE_URL");
		expect(out).toContain("3:1  ✖ error    EG003  PORT");
		expect(out).toContain("    hint: Set PORT=3000");
		expect(out).toContain("2:1  ⚠ warning  EG010  REDIS_URL");
		expect(out.endsWith("✖ 2 errors, 1 warning\n")).toBe(true);

		const empty = formatText([], { color: false });
		expect(empty).toBe("✔ No problems found\n");
	});

	it("text output has no ANSI codes when color is false", () => {
		const out = formatText(sampleDiagnostics, { color: false });
		expect(out).not.toContain("\x1b[");

		const colored = formatText(sampleDiagnostics, { color: true });
		expect(colored).toContain("\x1b[");
		expect(colored).toContain("\x1b[0m");
	});

	it("json output matches the documented envelope", () => {
		const out = formatJson(sampleDiagnostics);
		expect(out.endsWith("\n")).toBe(true);
		const parsed = JSON.parse(out) as {
			version: number;
			summary: { errors: number; warnings: number };
			diagnostics: Diagnostic[];
		};
		expect(parsed.version).toBe(1);
		expect(parsed.summary).toEqual({ errors: 2, warnings: 1 });
		expect(parsed.diagnostics).toHaveLength(3);

		const emptyParsed = JSON.parse(formatJson([])) as {
			version: number;
			summary: { errors: number; warnings: number };
			diagnostics: Diagnostic[];
		};
		expect(emptyParsed).toEqual({
			version: 1,
			summary: { errors: 0, warnings: 0 },
			diagnostics: [],
		});
	});

	it("github output emits one annotation per diagnostic with file and line", () => {
		const out = formatGithub(sampleDiagnostics);
		const lines = out.trimEnd().split("\n");
		expect(lines).toHaveLength(3);
		expect(lines[0]).toBe(
			"::error file=.env,line=3,col=1,title=EG003 invalid-value::PORT must be an integer between 1 and 65535",
		);
		expect(lines[2]).toBe(
			"::warning file=.env.example,line=2,col=1,title=EG010 example-missing-key::Example file is missing key REDIS_URL",
		);

		const noFile = formatGithub([
			diag("EG002", "Unused extra variable", { severity: "warning" }),
		]);
		expect(noFile).toBe("::warning::Unused extra variable\n");
		expect(formatGithub([])).toBe("");
	});

	it("github output escapes special characters", () => {
		const out = formatGithub([
			diag("EG003", "100% bad\nnext line\rreturn", {
				file: "a,b:c.env",
				line: 1,
			}),
		]);
		expect(out).toBe(
			"::error file=a%2Cb%3Ac.env,line=1,title=EG003 invalid-value::100%25 bad%0Anext line%0Dreturn\n",
		);
	});

	it("no reporter leaks a planted secret", () => {
		const planted = ["super", "secret", "token", "98765"].join("-");
		const secretDiag = diag(
			"EG020",
			`Potential secret detected (${redact(planted)})`,
			{
				file: ".env",
				line: 4,
				column: 1,
				key: "API_TOKEN",
			},
		);

		expect(formatText([secretDiag], { color: false })).not.toContain(planted);
		expect(formatText([secretDiag], { color: true })).not.toContain(planted);
		expect(formatJson([secretDiag])).not.toContain(planted);
		expect(formatGithub([secretDiag])).not.toContain(planted);
	});
});
