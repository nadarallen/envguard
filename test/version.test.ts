import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/index.ts";

describe("version", () => {
	it("VERSION constant matches package.json version", () => {
		const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
			version: string;
		};
		expect(VERSION).toBe(pkg.version);
	});
});
