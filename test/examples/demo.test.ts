import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Diagnostic } from "../../src/report/diagnostic.ts";

const dirs: string[] = [];
afterEach(async () => {
	await Promise.all(
		dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })),
	);
});

/** Runs the real program in a copy of the demo outside git, as its README says. */
async function demo() {
	const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "envguard-demo-"));
	dirs.push(cwd);
	await fs.cp("examples/demo", cwd, { recursive: true });
	return (...args: string[]) => {
		const result = spawnSync(
			process.execPath,
			[path.resolve("src/cli.ts"), ...args],
			{ cwd, encoding: "utf8", env: { PATH: process.env.PATH } },
		);
		return { code: result.status, out: result.stdout, cwd };
	};
}

function codes(json: string): string[] {
	const report = JSON.parse(json) as { diagnostics: Diagnostic[] };
	return report.diagnostics.map((d) => d.code).sort();
}

describe("examples/demo", () => {
	it("demo produces the documented findings", async () => {
		const run = await demo();
		const { code, out } = run("check", "--format", "json");
		expect(code).toBe(1);
		expect(codes(out)).toEqual([
			"EG001",
			"EG002",
			"EG003",
			"EG003",
			"EG010",
			"EG012",
			"EG023",
		]);
		expect(out).not.toContain("not-a-real-secret");
	});

	it.each(["ts", "json"])(
		"check and generate accept what init --format %s drafted",
		async (format) => {
			const run = await demo();
			const { cwd } = run("--version");
			await fs.rm(path.join(cwd, "env.schema.ts"));
			await fs.rm(path.join(cwd, "env.schema.json"));
			expect(run("init", "--format", format).code).toBe(0);
			// The only finding is the example's empty SESSION_SECRET: the draft loads and is used.
			const args = [
				"--env",
				".env.example",
				"--no-secrets",
				"--format",
				"json",
			];
			expect(codes(run("check", ...args).out)).toEqual(["EG004"]);
			expect(run("generate", "--out", "src/env.ts").code).toBe(0);
		},
	);

	it("init drafts a schema that loads in a CommonJS project", async () => {
		const run = await demo();
		const { cwd } = run("--version");
		await fs.rm(path.join(cwd, "env.schema.ts"));
		await fs.rm(path.join(cwd, "env.schema.json"));
		await fs.writeFile(path.join(cwd, "package.json"), '{"type":"commonjs"}');
		expect(run("init").code).toBe(0);
		const args = ["--env", ".env.example", "--no-secrets", "--format", "json"];
		expect(codes(run("check", ...args).out)).toEqual(["EG004"]);
	});

	it("its valid environment passes", async () => {
		const run = await demo();
		const args = ["check", "--env", ".env.ci", "--example", ".env.ci"];
		const { code, out } = run(...args, "--format", "json");
		expect(codes(out)).toEqual([]);
		expect(code).toBe(0);
	});

	it("its two schemas say the same", async () => {
		const run = await demo();
		const results = await Promise.all(
			["env.schema.ts", "env.schema.json"].map(async (schema) => {
				const { code, out, cwd } = run("check", "--schema", schema);
				const made = `${schema}.generated.ts`;
				expect(run("generate", "--schema", schema, "--out", made).code).toBe(0);
				return [code, out, await fs.readFile(path.join(cwd, made), "utf8")];
			}),
		);
		expect(results[1]).toEqual(results[0]);
	});

	it("its accessor is up to date", async () => {
		const run = await demo();
		const args = ["--schema", "env.schema.json", "--out", "src/env.ts"];
		expect(run("generate", ...args, "--check").code).toBe(0);
	});
});
