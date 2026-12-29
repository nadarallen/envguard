import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

describe("cli init", () => {
	it("writes env.schema.ts by default from .env.example", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example":
					"# Server port\nPORT=3000\nAPI_KEY=changeme\n",
			},
		});

		const code = await main(["init"], io);
		expect(code).toBe(0);
		const written = io.files.get("/workspace/env.schema.ts");
		expect(written).toBeDefined();
		expect(written).toContain('PORT: e.port().description("Server port")');
		expect(written).toContain("API_KEY: e.string().secret()");
		expect(io.err.join("")).toContain("wrote env.schema.ts");
	});

	it("writes env.schema.json when --format json is passed", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "PORT=3000\nDEBUG=true\n",
			},
		});

		const code = await main(["init", "--format", "json"], io);
		expect(code).toBe(0);
		const written = io.files.get("/workspace/env.schema.json");
		expect(written).toBeDefined();
		const parsed = JSON.parse(written ?? "{}");
		expect(parsed.vars.PORT.type).toBe("port");
		expect(parsed.vars.DEBUG.type).toBe("boolean");
	});

	it("refuses to overwrite an existing schema without --force", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "PORT=3000\n",
				"/workspace/env.schema.ts": "// existing\n",
			},
		});

		const code = await main(["init"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("already exists");
		expect(io.files.get("/workspace/env.schema.ts")).toBe("// existing\n");

		const forceCode = await main(["init", "--force"], io);
		expect(forceCode).toBe(0);
		expect(io.files.get("/workspace/env.schema.ts")).toContain("e.port()");
	});

	it("exits 2 when example file is missing", async () => {
		const io = createMemoryIo({ files: {} });

		const code = await main(["init"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("example file not found");
	});

	it("skips non-identifier keys with a notice", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "FOO.BAR=1\nPORT=3000\n",
			},
		});

		const code = await main(["init"], io);
		expect(code).toBe(0);
		expect(io.err.join("")).toContain("FOO.BAR");
		const written = io.files.get("/workspace/env.schema.ts") ?? "";
		expect(written).not.toContain("FOO.BAR");
		expect(written).toContain("PORT: e.port()");
	});

	it("prints help for init --help", async () => {
		const io = createMemoryIo({ files: {} });
		const code = await main(["init", "--help"], io);
		expect(code).toBe(0);
		expect(io.out.join("")).toContain("envguard init");
	});

	it("drops secret comments in both ts and json formats without leaking them", async () => {
		const token = ["gh", "p_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join("");
		const example = [
			`# OLD_TOKEN=${token}`,
			"GH_TOKEN=placeholder",
			`# rotate ${token} monthly`,
			"ROTATE_TOKEN=placeholder",
		].join("\n");

		for (const format of ["ts", "json"] as const) {
			const io = createMemoryIo({
				files: { "/workspace/.env.example": example },
			});
			const code = await main(["init", "--format", format], io);
			expect(code).toBe(0);
			const outFile =
				format === "json"
					? "/workspace/env.schema.json"
					: "/workspace/env.schema.ts";
			const written = io.files.get(outFile) ?? "";
			expect(written).not.toContain(token);
			expect(io.out.join("")).not.toContain(token);
			expect(io.err.join("")).not.toContain(token);
			expect(io.err.join("")).toContain(
				"notice: comment at .env.example:1 not used as a description",
			);
			expect(io.err.join("")).toContain(
				"notice: comment at .env.example:3 not used as a description",
			);
		}
	});

	it("skips __proto__ with a notice while keeping constructor and toString", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example":
					"__proto__=bad\nconstructor=ok\ntoString=ok\n",
			},
		});

		const code = await main(["init"], io);
		expect(code).toBe(0);
		expect(io.err.join("")).toContain("skipping non-identifier key __proto__");
		const written = io.files.get("/workspace/env.schema.ts") ?? "";
		expect(written).not.toContain("__proto__");
		expect(written).toContain("constructor: e.string()");
		expect(written).toContain("toString: e.string()");
	});

	it("writes env.schema.mts when package.json says commonjs", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "PORT=3000\n",
				"/workspace/package.json": '{"type":"commonjs"}',
			},
		});
		expect(await main(["init"], io)).toBe(0);
		expect(io.files.has("/workspace/env.schema.mts")).toBe(true);
		expect(io.files.has("/workspace/env.schema.ts")).toBe(false);
	});

	it("refuses beside another schema unless forced or given --out", async () => {
		const files = {
			"/workspace/.env.example": "PORT=3000\n",
			"/workspace/env.schema.json": "{}",
		};
		const io = createMemoryIo({ files });
		expect(await main(["init"], io)).toBe(2);
		expect(io.err.join("")).toContain("env.schema.json");
		expect(io.files.has("/workspace/env.schema.ts")).toBe(false);
		expect(await main(["init", "--out", "draft.ts"], io)).toBe(0);
		expect(await main(["init", "--force"], io)).toBe(0);
		expect(io.err.join("")).not.toContain("warning:");
	});

	it("says when the forced draft will not be used", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "PORT=3000\n",
				"/workspace/env.schema.ts": "// old\n",
			},
		});
		expect(await main(["init", "--force", "--format", "json"], io)).toBe(0);
		expect(io.err.join("")).toContain("env.schema.ts is still there");
	});

	it("does not write through a dangling link", async () => {
		const io = createMemoryIo({
			files: { "/workspace/.env.example": "PORT=3000\n" },
		});
		io.fileKind = async (p) =>
			p === "/workspace/env.schema.ts" ? "other" : "missing";
		expect(await main(["init"], io)).toBe(2);
		expect(io.files.has("/workspace/env.schema.ts")).toBe(false);
	});
});
