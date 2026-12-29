import { describe, expect, it } from "vitest";
import { scanModeForFile } from "../../src/cli/commands/scan.ts";
import { main } from "../../src/cli/main.ts";
import { fakeSecretForPattern } from "../helpers/fake-secrets.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";

describe("cli scan", () => {
	it("scans the given files and exits 1 on a finding", async () => {
		const secret = fakeSecretForPattern("github-pat");
		const io = createMemoryIo({
			files: {
				"/workspace/config.env": `API_KEY=${secret}\n`,
				"/workspace/clean.txt": "hello world\n",
			},
		});

		const code = await main(["scan", "config.env", "clean.txt"], io);
		expect(code).toBe(1);
		const out = io.out.join("");
		expect(out).toContain("EG020");
		expect(out).toContain("config.env");
		expect(out).not.toContain(secret);
	});

	it("chooses the scan mode from the file name", () => {
		expect(scanModeForFile(".env.example")).toBe("example");
		expect(scanModeForFile(".env.sample")).toBe("example");
		expect(scanModeForFile(".env.template")).toBe("example");
		expect(scanModeForFile("app.env.example")).toBe("example");
		expect(scanModeForFile(".env")).toBe("env");
		expect(scanModeForFile(".env.local")).toBe("env");
		expect(scanModeForFile("package-lock.json")).toBe("generic");
		expect(scanModeForFile("src/config.ts")).toBe("generic");
	});

	it("staged mode scans staged content via the git port", async () => {
		const secret = fakeSecretForPattern("github-pat");
		const io = createMemoryIo({
			files: {
				"/workspace/.env.example": "API_KEY=placeholder\n",
			},
			staged: {
				".env.example": `API_KEY=${secret}\n`,
				"sub/my file.txt": "clean\n",
				".env": "PORT=3000\n",
			},
		});

		const code = await main(["scan", "--staged", "--format", "json"], io);
		expect(code).toBe(1);
		const parsed = JSON.parse(io.out.join("")) as {
			diagnostics: Array<{ code: string; file?: string }>;
		};
		expect(
			parsed.diagnostics.some(
				(d) => d.code === "EG023" && d.file === ".env.example",
			),
		).toBe(true);
		expect(
			parsed.diagnostics.some((d) => d.code === "EG022" && d.file === ".env"),
		).toBe(true);
	});

	it("staged mode outside a repository exits 2", async () => {
		const io = createMemoryIo({
			isRepo: false,
		});

		const code = await main(["scan", "--staged"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("not a git repository");
	});

	it("missing file argument is reported and exits 2", async () => {
		const io = createMemoryIo();
		const code = await main(["scan"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("missing file argument");
	});

	it("exits 0 silently when zero files are staged", async () => {
		const io = createMemoryIo({
			staged: {},
		});

		const code = await main(["scan", "--staged"], io);
		expect(code).toBe(0);
		expect(io.out.join("")).toBe("");
		expect(io.err.join("")).toBe("");

		const ioJson = createMemoryIo({
			staged: {},
		});
		const codeJson = await main(
			["scan", "--staged", "--format", "json"],
			ioJson,
		);
		expect(codeJson).toBe(0);
		const parsed = JSON.parse(ioJson.out.join(""));
		expect(parsed.diagnostics).toEqual([]);
		expect(ioJson.err.join("")).toBe("");
	});

	it("exits 2 when files and --staged are both passed", async () => {
		const io = createMemoryIo();
		const code = await main(["scan", "--staged", "foo.txt"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain(
			"cannot pass files together with --staged",
		);
	});

	it("reports missing file and exits 2 while still checking other files", async () => {
		const secret = fakeSecretForPattern("github-pat");
		const io = createMemoryIo({
			files: {
				"/workspace/ok.env": `API_KEY=${secret}\n`,
			},
		});

		const code = await main(["scan", "missing.txt", "ok.env"], io);
		expect(code).toBe(2);
		expect(io.err.join("")).toContain("missing.txt");
		expect(io.out.join("")).toContain("EG020");
	});

	it("skips binary files with a notice on stderr", async () => {
		const io = createMemoryIo({
			files: {
				"/workspace/bin.dat": "abc\0def",
			},
		});

		const code = await main(["scan", "bin.dat"], io);
		expect(code).toBe(0);
		expect(io.err.join("")).toContain("skipped 1");
	});

	it("prints scan help on --help", async () => {
		const io = createMemoryIo();
		const code = await main(["scan", "--help"], io);
		expect(code).toBe(0);
		expect(io.out.join("")).toContain("envguard scan");
	});
});
