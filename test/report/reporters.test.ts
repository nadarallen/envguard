import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import { type Diagnostic, diag } from "../../src/report/diagnostic.ts";
import { formatGithub } from "../../src/report/github.ts";
import { formatJson } from "../../src/report/json.ts";
import { formatText } from "../../src/report/text.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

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

	it("escapes U+009b in key and file name in text and github formats", () => {
		const d = diag("EG003", "bad value", {
			file: "bad\u009bfile.env",
			key: "BAD\u009bKEY",
			line: 1,
		});
		const textOut = formatText([d], { color: false });
		expect(textOut).not.toContain("\u009b");
		expect(textOut).toContain("bad\\x9bfile.env");
		expect(textOut).toContain("BAD\\x9bKEY");

		const ghOut = formatGithub([d]);
		expect(ghOut).not.toContain("\u009b");
		expect(ghOut).toContain("bad\\x9bfile.env");
	});

	it("formats 200,000 findings through formatText without stack overflow", () => {
		const many = Array.from({ length: 200_000 }, (_, i) =>
			diag("EG003", `bad ${i}`, {
				file: ".env",
				key: `KEY_${i}`,
				line: i + 1,
			}),
		);
		const out = formatText(many, { color: false });
		expect(out).toContain("200000 errors");
	});

	it("no reporter leaks a planted secret", async () => {
		const planted = ["super", "secret", "token", "987654321"].join("-");
		const schemaJson = JSON.stringify({
			vars: {
				API_TOKEN: { type: "port", secret: true },
			},
		});

		const assertNoLeak = (output: string) => {
			expect(output).not.toContain(planted);
			for (let i = 0; i <= planted.length - 8; i++) {
				expect(output).not.toContain(planted.slice(i, i + 8));
			}
		};

		for (const format of ["text", "json", "github"] as const) {
			const ioFile = createMemoryIo({
				files: {
					"/workspace/env.schema.json": schemaJson,
					"/workspace/.env": `API_TOKEN=${planted}\n`,
				},
			});
			const codeFile = await main(
				["check", "--no-drift", "--no-secrets", "--format", format],
				ioFile,
			);
			expect(ioFile.err.join("")).toBe("");
			expect(codeFile).toBe(1);
			assertNoLeak(ioFile.out.join("") + ioFile.err.join(""));

			const ioProc = createMemoryIo({
				files: { "/workspace/env.schema.json": schemaJson },
				env: { API_TOKEN: planted },
			});
			const codeProc = await main(
				[
					"check",
					"--from-process",
					"--no-drift",
					"--no-secrets",
					"--format",
					format,
				],
				ioProc,
			);
			expect(codeProc).toBe(1);
			assertNoLeak(ioProc.out.join("") + ioProc.err.join(""));
		}
	});
});
