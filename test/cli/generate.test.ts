import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import { generateAccessor } from "../../src/generate/accessor.ts";
import { compileJsonSchema } from "../../src/schema/json.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

const SCHEMA_JSON = JSON.stringify({
	vars: {
		PORT: { type: "port", default: 3000 },
		NODE_ENV: { type: "enum", values: ["development", "production"] },
	},
});

describe("cli generate", () => {
	it("generate --check exits 1 when the file is stale and 0 when fresh", async () => {
		const schema = compileJsonSchema(
			JSON.parse(SCHEMA_JSON),
			"env.schema.json",
		);
		const fresh = generateAccessor(schema);

		const staleIo = createMemoryIo({
			files: {
				"/workspace/env.schema.json": SCHEMA_JSON,
				"/workspace/src/env.ts": "// stale\n",
			},
		});
		expect(
			await main(["generate", "--out", "src/env.ts", "--check"], staleIo),
		).toBe(1);
		expect(staleIo.err.join("")).toContain("stale");

		const freshIo = createMemoryIo({
			files: {
				"/workspace/env.schema.json": SCHEMA_JSON,
				"/workspace/src/env.ts": fresh,
			},
		});
		expect(
			await main(["generate", "--out", "src/env.ts", "--check"], freshIo),
		).toBe(0);

		const crlfIo = createMemoryIo({
			files: {
				"/workspace/env.schema.json": SCHEMA_JSON,
				"/workspace/src/env.ts": fresh.replaceAll("\n", "\r\n"),
			},
		});
		expect(
			await main(["generate", "--out", "src/env.ts", "--check"], crlfIo),
		).toBe(0);
	});

	it("writes the generated file and exits 0", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": SCHEMA_JSON,
			},
		});
		const code = await main(["generate", "--out", "env.ts"], io);
		expect(code).toBe(0);
		expect(io.err.join("")).toContain("wrote env.ts");
		expect(io.files.get("/workspace/env.ts")).toContain("export interface Env");
	});

	it("exits 2 when --out is missing or parent directory does not exist", async () => {
		const missingOutIo = createMemoryIo({});
		expect(await main(["generate"], missingOutIo)).toBe(2);

		const noDirIo = createMemoryIo({
			files: { "/workspace/env.schema.json": SCHEMA_JSON },
		});
		noDirIo.writeFile = async () => {
			const err = new Error("ENOENT") as NodeJS.ErrnoException;
			err.code = "ENOENT";
			throw err;
		};
		expect(await main(["generate", "--out", "missing/env.ts"], noDirIo)).toBe(
			2,
		);
		expect(noDirIo.err.join("")).toContain("parent directory does not exist");
	});

	it("prints help for generate --help", async () => {
		const io = createMemoryIo({});
		expect(await main(["generate", "--help"], io)).toBe(0);
		expect(io.out.join("")).toContain("envguard generate");
	});

	it("refuses to replace a file it did not write", async () => {
		const io = createMemoryIo({
			files: { "/workspace/env.schema.json": SCHEMA_JSON },
		});
		expect(await main(["generate", "--out", "env.schema.json"], io)).toBe(2);
		expect(io.err.join("")).toContain("was not written by envguard");
		expect(io.files.get("/workspace/env.schema.json")).toBe(SCHEMA_JSON);
		expect(await main(["generate", "--out", "src/env.ts"], io)).toBe(0);
		expect(await main(["generate", "--out", "src/env.ts"], io)).toBe(0);
	});
});
