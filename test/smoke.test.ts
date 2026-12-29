import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/index.ts";

describe("smoke", () => {
	it("exports a semver VERSION", () => {
		expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("package has zero runtime dependencies", () => {
		const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
			dependencies?: Record<string, string>;
		};
		expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
	});

	it("src is directly runnable by node", () => {
		const result = spawnSync(process.execPath, ["src/cli.ts", "--version"], {
			encoding: "utf8",
		});
		expect(result.status).toBe(0);
		expect(result.stdout).toContain("envguard");
	});
});
