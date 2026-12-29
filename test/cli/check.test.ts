import { describe, expect, it } from "vitest";
import { main } from "../../src/cli/main.ts";
import { fakeSecretForPattern } from "../helpers/fake-secrets.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

const VALID_SCHEMA = JSON.stringify({
	vars: {
		PORT: { type: "port" },
		NODE_ENV: {
			type: "enum",
			values: ["development", "production", "test"],
		},
	},
});

describe("cli check", () => {
	it("exits 0 and prints success for a valid project", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check"], io);
		expect(code).toBe(0);
		expect(io.out.join("")).toContain("No problems found");
	});

	it("exits 1 with EG001 and EG003 for a broken env", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=not-a-port\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check"], io);
		expect(code).toBe(1);
		const out = io.out.join("");
		expect(out).toContain("EG001");
		expect(out).toContain("EG003");
	});

	it("exits 2 for an unknown flag and prints usage to stderr", async () => {
		const io = createMemoryIo();
		const code = await main(["check", "--nope"], io);
		expect(code).toBe(2);
		const err = io.err.join("");
		expect(err).toContain("unknown option '--nope'");
		expect(err).toContain("envguard check --help");
	});

	it("exits 2 when no schema can be found and names what it looked for", async () => {
		const io = createMemoryIo({ cwd: "/workspace/nonexistent-dir" });
		expect(await main(["check"], io)).toBe(2);
		expect(io.err.join("")).toContain(
			"No schema file found in /workspace/nonexistent-dir (looked for env.schema.ts, env.schema.mts",
		);
	});

	it("prefers env.schema.ts over env.schema.json", async () => {
		// Only the kind of file is asked for in memory, so loading it fails and names it.
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.ts": "",
				"/workspace/env.schema.json": VALID_SCHEMA,
			},
		});
		expect(await main(["check"], io)).toBe(2);
		expect(io.err.join("")).toContain("env.schema.ts");
	});

	it("from-process validates io.env instead of a file", async () => {
		const io = createMemoryIo({
			env: { PORT: "8080", NODE_ENV: "production" },
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check", "--from-process"], io);
		expect(code).toBe(0);
	});

	it("strict turns extra keys into errors", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
			},
		});

		const nonStrictCode = await main(["check"], io);
		expect(nonStrictCode).toBe(0);

		const strictIo = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
			},
		});
		const strictCode = await main(["check", "--strict"], strictIo);
		expect(strictCode).toBe(1);
		expect(strictIo.out.join("")).toContain("EG002");
	});

	it("max-warnings fails when warnings exceed the limit", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\nEXTRA=1\n",
			},
		});

		const code = await main(["check", "--max-warnings", "0"], io);
		expect(code).toBe(1);
	});

	it("no-drift and no-secrets disable those rule groups", async () => {
		const fakePrefix = "ghp_";
		const fakeBody = "1234567890abcdefghijklmnopqrstuvwxyzABCD";
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\n",
				"/workspace/.env.example": `PORT=3000\nSECRET=${fakePrefix}${fakeBody}\n`,
			},
			tracked: [".env"],
		});

		const code = await main(["check", "--no-drift", "--no-secrets"], io);
		expect(code).toBe(0);
	});

	it("format json prints a single parseable document to stdout", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=bad\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check", "--format", "json"], io);
		expect(code).toBe(1);
		const parsed = JSON.parse(io.out.join(""));
		expect(parsed.version).toBe(1);
		expect(parsed.summary.errors).toBe(2);
		expect(Array.isArray(parsed.diagnostics)).toBe(true);
	});

	it("missing env file reports required vars and a notice", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check"], io);
		expect(code).toBe(1);
		expect(io.err.join("")).toContain("env file not found");
		expect(io.out.join("")).toContain("EG001");
	});

	it("--version and --help work", async () => {
		const vIo = createMemoryIo();
		expect(await main(["--version"], vIo)).toBe(0);
		expect(vIo.out.join("")).toContain("envguard");

		const hIo = createMemoryIo();
		expect(await main(["--help"], hIo)).toBe(0);
		const help = hIo.out.join("");
		expect(help).toContain("check");
		expect(help).toContain("scan");
		expect(help).toContain("generate");
		expect(help).toContain("init");
		expect(help).toContain("hook");
	});

	it("NO_COLOR empty string disables color on TTY", async () => {
		const io = createMemoryIo({
			isTTY: true,
			env: { NO_COLOR: "" },
			files: {
				"/workspace/env.schema.json": VALID_SCHEMA,
				"/workspace/.env": "PORT=3000\nNODE_ENV=development\n",
				"/workspace/.env.example": "PORT=3000\nNODE_ENV=development\n",
			},
		});

		const code = await main(["check"], io);
		expect(code).toBe(0);
		expect(io.out.join("")).not.toContain("\x1b[");
	});

	it("unknown command exits 2", async () => {
		const io = createMemoryIo();
		const code = await main(["bogus"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("unknown command 'bogus'");
	});

	it("reads a tracked .env in a subfolder for secrets", async () => {
		const io = createMemoryIo({
			cwd: "/workspace/sub",
			files: {
				"/workspace/sub/env.schema.json":
					'{"vars":{"A_TOKEN":{"type":"string"}}}',
				"/workspace/sub/.env": `A_TOKEN=${fakeSecretForPattern("github-pat")}\n`,
			},
			tracked: ["sub/.env"],
		});
		await main(["check", "--format", "json"], io);
		expect(io.out.join("")).toContain("EG020");
	});

	it("--quiet still says how many warnings made it fail", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": '{"vars":{"A":{"type":"string"}}}',
				"/workspace/.env": "A=1\nB=2\n",
			},
		});
		const code = await main(["check", "--quiet", "--max-warnings", "0"], io);
		expect(code).toBe(1);
		expect(io.out.join("")).toContain("1 warning");
		expect(io.out.join("")).not.toContain("No problems");
	});

	it("survives a file with very many broken lines", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/env.schema.json": '{"vars":{}}',
				"/workspace/.env": "x\n".repeat(200_000),
			},
		});
		expect(await main(["check", "--format", "json"], io)).toBe(1);
	});
});
