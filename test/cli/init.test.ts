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
});
