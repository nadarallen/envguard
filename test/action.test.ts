import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fakeSecretForPattern } from "./helpers/fake-secrets.ts";
import {
	createTempGitRepo,
	hasGit,
	type TempGitRepo,
} from "./helpers/temp-git.ts";

const text = readFileSync("action.yml", "utf8").replaceAll("\r\n", "\n");
/** The shell script of the last step, without its YAML indentation. */
const script = (text.split("      run: |\n")[1] ?? "").replace(/^ {8}/gm, "");
const inputNames = [
	...(text.split("\nruns:")[0] ?? "").matchAll(/^ {2}([a-z-]+):$/gm),
].map((m) => m[1] ?? "");

describe("action.yml", () => {
	it("action inputs map to cli flags", () => {
		expect(inputNames).toEqual([
			"schema",
			"env-file",
			"example",
			"from-process",
			"strict",
			"scan",
			"working-directory",
		]);
		for (const name of inputNames.filter((n) => n !== "working-directory")) {
			const variable = `INPUT_${name.toUpperCase().replaceAll("-", "_")}`;
			expect(text).toContain(`${variable}: \${{ inputs.${name} }}`);
			expect(script).toContain(`"$${variable}"`);
		}
		for (const flag of [
			"--schema",
			"--env",
			"--example",
			"--from-process",
			"--strict",
		]) {
			expect(script).toContain(flag);
		}
		expect(text).toContain(
			`working-directory: \${{ inputs.working-directory }}`,
		);
	});

	it("action runs src/cli.ts directly", () => {
		expect(script).toContain('node "$GITHUB_ACTION_PATH/src/cli.ts"');
	});

	it("puts no expression into the shell script", () => {
		expect(script).not.toContain("${{");
	});
});

describe.skipIf(!hasGit || process.platform === "win32")(
	"the action's script",
	() => {
		const repos: TempGitRepo[] = [];
		afterEach(async () => {
			await Promise.all(repos.splice(0).map((r) => r.cleanup()));
		});

		async function demo() {
			const repo = await createTempGitRepo();
			repos.push(repo);
			const cwd = path.join(repo.dir, "my app");
			await fs.mkdir(cwd);
			for (const file of ["env.schema.json", ".env.ci"]) {
				await fs.copyFile(`examples/demo/${file}`, path.join(cwd, file));
			}
			const run = (inputs: Record<string, string> = {}) => {
				const result = spawnSync(
					"bash",
					["--noprofile", "--norc", "-eo", "pipefail", "-c", script],
					{
						cwd,
						encoding: "utf8",
						env: {
							PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
							GITHUB_ACTION_PATH: path.resolve("."),
							GITHUB_WORKSPACE: repo.dir,
							INPUT_SCHEMA: "",
							INPUT_ENV_FILE: ".env.ci",
							INPUT_EXAMPLE: ".env.ci",
							INPUT_FROM_PROCESS: "false",
							INPUT_STRICT: "false",
							INPUT_SCAN: "true",
							...inputs,
						},
					},
				);
				return { code: result.status, out: result.stdout + result.stderr };
			};
			return { repo, run };
		}

		it("passes a valid environment", async () => {
			const { run } = await demo();
			const { code, out } = run();
			expect(out).toContain("no errors found");
			expect(code).toBe(0);
		});

		it("fails on a bad value and points at the file from the checkout", async () => {
			const { repo, run } = await demo();
			await repo.writeFile("my app/.env.bad", "PORT=80a\n");
			const { code, out } = run({ INPUT_ENV_FILE: ".env.bad" });
			expect(code).toBe(1);
			expect(out).toContain("::error file=my app/.env.bad,line=1");
		});

		it("fails when only the scan finds something", async () => {
			const { repo, run } = await demo();
			const secret = fakeSecretForPattern("github-pat");
			await repo.writeFile("my app/sub/.env.two words", `API_KEY=${secret}\n`);
			await repo.git(["add", "."]);
			await repo.git(["rm", "-q", "--cached", "my app/.env.ci"]);

			const { code, out } = run();
			expect(code).toBe(1);
			expect(out).toContain(
				"::error file=my app/sub/.env.two words,line=1,title=EG020",
			);
			expect(out).not.toContain(secret);
		});

		it("refuses another word than true or false", async () => {
			const { run } = await demo();
			for (const name of ["FROM_PROCESS", "STRICT", "SCAN"]) {
				const { code, out } = run({ [`INPUT_${name}`]: "yes" });
				expect(code).toBe(2);
				expect(out).toContain("must be true or false");
			}
		});
	},
);
