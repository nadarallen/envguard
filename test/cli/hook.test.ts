import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	HOOK_MARKER,
	type HookOptions,
	renderHook,
	runHook,
} from "../../src/cli/commands/hook.ts";
import { createNodeIo, type Io } from "../../src/cli/io.ts";
import { main } from "../../src/cli/main.ts";
import { fakeSecretForPattern, fakeToken } from "../helpers/fake-secrets.ts";
import { createMemoryIo } from "../helpers/memory-io.ts";
import {
	createTempGitRepo,
	hasGit,
	type TempGitRepo,
} from "../helpers/temp-git.ts";

const FOREIGN = "#!/bin/sh\necho mine\n";
const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
/** Runs this checkout's CLI, because the temporary repository has no envguard installed. */
const SOURCE_CLI = `${quote(process.execPath)} ${quote(path.resolve("src/cli.ts"))}`;

const repos: TempGitRepo[] = [];
afterEach(async () => {
	await Promise.all(repos.splice(0).map((r) => r.cleanup()));
});

interface Session {
	repo: TempGitRepo;
	hookPath: string;
	run(
		action: HookOptions["action"],
		opts?: { force?: boolean; cwd?: string; command?: string },
	): Promise<{ code: number; out: string; err: string }>;
}

async function session(): Promise<Session> {
	const repo = await createTempGitRepo();
	repos.push(repo);
	return {
		repo,
		hookPath: path.join(repo.dir, ".git", "hooks", "pre-commit"),
		async run(action, { force = false, cwd = repo.dir, command } = {}) {
			let out = "";
			let err = "";
			const io: Io = {
				...createNodeIo(cwd),
				stdout: (s) => {
					out += s;
				},
				stderr: (s) => {
					err += s;
				},
			};
			const code = await runHook({ action, force }, io, command);
			return { code, out, err };
		},
	};
}

describe.skipIf(!hasGit)("cli hook in a real repository", () => {
	it("installs an executable hook with the marker", async () => {
		const s = await session();
		const { code, out } = await s.run("install");
		expect(code).toBe(0);
		expect(out).toContain(".git/hooks/pre-commit");
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(
			"#!/bin/sh\n# envguard-hook v1\nnpx --no-install envguard scan --staged || exit 1\n",
		);
		if (process.platform !== "win32") {
			expect((await fs.stat(s.hookPath)).mode & 0o777).toBe(0o755);
		}
		const left = await fs.readdir(path.dirname(s.hookPath));
		expect(left.filter((f) => f.endsWith(".tmp"))).toEqual([]);
	});

	it("refuses to overwrite a foreign hook without force", async () => {
		const s = await session();
		await s.repo.writeFile(".git/hooks/pre-commit", FOREIGN);
		const { code, err } = await s.run("install");
		expect(code).toBe(2);
		expect(err).toContain("--force");
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(FOREIGN);
	});

	it("overwrites a foreign hook with force", async () => {
		const s = await session();
		await s.repo.writeFile(".git/hooks/pre-commit", FOREIGN);
		expect((await s.run("install", { force: true })).code).toBe(0);
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(renderHook());
	});

	it("install is idempotent", async () => {
		const s = await session();
		await s.run("install");
		await fs.chmod(s.hookPath, 0o644);
		const { code, out } = await s.run("install");
		expect(code).toBe(0);
		expect(out).toContain("already installed");
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(renderHook());
		if (process.platform !== "win32") {
			expect((await fs.stat(s.hookPath)).mode & 0o777).toBe(0o755);
		}
	});

	it("uninstall removes only an envguard hook", async () => {
		const s = await session();
		await s.repo.writeFile(".git/hooks/pre-commit", FOREIGN);
		expect((await s.run("uninstall")).code).toBe(2);
		expect((await s.run("uninstall", { force: true })).code).toBe(2);
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(FOREIGN);

		await s.run("install", { force: true });
		expect((await s.run("uninstall")).code).toBe(0);
		await expect(fs.stat(s.hookPath)).rejects.toThrow("ENOENT");

		const again = await s.run("uninstall");
		expect(again.code).toBe(0);
		expect(again.out).toContain("No pre-commit hook");
	});

	it("keeps lines somebody added to the hook unless forced", async () => {
		const s = await session();
		const edited = `${renderHook()}npm run lint\n`;
		await s.repo.writeFile(".git/hooks/pre-commit", edited);
		expect((await s.run("install")).code).toBe(2);
		expect((await s.run("uninstall")).code).toBe(2);
		expect(await fs.readFile(s.hookPath, "utf8")).toBe(edited);
		expect((await s.run("uninstall", { force: true })).code).toBe(0);
		await expect(fs.stat(s.hookPath)).rejects.toThrow("ENOENT");
	});

	it.skipIf(process.platform === "win32")(
		"never writes through a symbolic link",
		async () => {
			const s = await session();
			// Even a link to a file that carries the marker belongs to somebody else.
			const target = await s.repo.writeFile("shared-hook", renderHook());
			await fs.rm(s.hookPath, { force: true });
			await fs.symlink(target, s.hookPath);
			expect((await s.run("install")).code).toBe(2);
			expect((await s.run("uninstall")).code).toBe(2);

			await fs.writeFile(target, FOREIGN);
			expect((await s.run("install", { force: true })).code).toBe(0);
			expect(await fs.readFile(target, "utf8")).toBe(FOREIGN);
			expect((await fs.lstat(s.hookPath)).isFile()).toBe(true);
		},
	);

	it("reports a folder in place of the hook and leaves it", async () => {
		const s = await session();
		await fs.rm(s.hookPath, { force: true });
		await s.repo.writeFile(".git/hooks/pre-commit/keep", "x");
		const { code, err } = await s.run("install", { force: true });
		expect(code).toBe(2);
		expect(err).toContain("cannot install");
		const left = await fs.readdir(path.dirname(s.hookPath));
		expect(left.filter((f) => f.endsWith(".tmp"))).toEqual([]);
		expect(await fs.readdir(s.hookPath)).toEqual(["keep"]);
	});

	it("follows core.hooksPath from a subfolder and makes the folder", async () => {
		const s = await session();
		await s.repo.git(["config", "core.hooksPath", "tools/my hooks"]);
		await s.repo.writeFile("sub/deep/file.txt", "x\n");
		const { code } = await s.run("install", {
			cwd: path.join(s.repo.dir, "sub", "deep"),
		});
		expect(code).toBe(0);
		expect(
			await fs.readFile(
				path.join(s.repo.dir, "tools", "my hooks", "pre-commit"),
				"utf8",
			),
		).toBe(renderHook());
		await expect(fs.stat(s.hookPath)).rejects.toThrow("ENOENT");
	});

	it("says so when the hooks folder is shared with other repositories", async () => {
		const own = await session();
		expect((await own.run("install")).out).not.toContain("core.hooksPath");
		await own.repo.git(["config", "core.hooksPath", "tools/hooks"]);
		expect((await own.run("install")).out).not.toContain("core.hooksPath");

		const other = await session();
		const shared = path.join(other.repo.dir, "shared-hooks");
		await own.repo.git(["config", "core.hooksPath", shared]);
		const { code, out } = await own.run("install");
		expect(code).toBe(0);
		expect(out).toContain("runs in every repository that uses this folder");
	});

	it("installed hook scans a file that replaces a tracked link", async () => {
		const s = await session();
		await s.repo.writeFile("target.txt", "x\n");
		await fs.symlink("target.txt", path.join(s.repo.dir, "conf.env.example"));
		await s.repo.git(["add", "."]);
		await s.repo.git(["commit", "-m", "first"]);
		await s.run("install", { command: SOURCE_CLI });

		await fs.rm(path.join(s.repo.dir, "conf.env.example"));
		await s.repo.writeFile(
			"conf.env.example",
			`API_KEY=${fakeSecretForPattern("github-pat")}\n`,
		);
		await s.repo.git(["add", "."]);
		await expect(s.repo.git(["commit", "-m", "leak"])).rejects.toThrow("EG023");
	});

	it("installed hook lets submodules and very large files through", async () => {
		const s = await session();
		await s.run("install", { command: SOURCE_CLI });
		await s.repo.writeFile("sub/a.txt", "x\n");
		await s.repo.git(["init", "sub"]);
		const identity = ["-c", "user.name=Test", "-c", "user.email=t@example.com"];
		await s.repo.git(["-C", "sub", "add", "."]);
		await s.repo.git(["-C", "sub", ...identity, "commit", "-m", "sub"]);
		await s.repo.git(["add", "sub"]);
		await s.repo.git(["commit", "-m", "add submodule"]);

		await s.repo.writeFile("big.txt", "a\n".repeat(5_500_000));
		await s.repo.writeFile("sub/a.txt", "y\n");
		await s.repo.git(["-C", "sub", ...identity, "commit", "-am", "next"]);
		await s.repo.git(["add", "."]);
		await s.repo.git(["commit", "-m", "big file"]);
		expect(await s.repo.git(["log", "--format=%s"])).toBe(
			"big file\nadd submodule\n",
		);

		// A large file must not hide a secret in the file next to it.
		await s.repo.writeFile("big.txt", "b\n".repeat(5_500_000));
		await s.repo.writeFile(
			"x.env.example",
			`API_KEY=${fakeSecretForPattern("github-pat")}\n`,
		);
		await s.repo.git(["add", "."]);
		await expect(s.repo.git(["commit", "-m", "leak"])).rejects.toThrow(
			/skipped 1 [\s\S]*EG023|EG023[\s\S]*skipped 1 /,
		);
	});

	it("installed hook blocks a commit containing a staged secret", async () => {
		const s = await session();
		const secret = fakeSecretForPattern("github-pat");
		expect((await s.run("install", { command: SOURCE_CLI })).code).toBe(0);
		await s.repo.writeFile("sub dir/app.env.example", `API_KEY=${secret}\n`);
		await s.repo.git(["add", "."]);
		// The working copy is clean again: what is staged decides.
		await s.repo.writeFile("sub dir/app.env.example", "API_KEY=\n");

		const failure = await s.repo.git(["commit", "-m", "add"]).then(
			() => null,
			(err: Error) => err.message,
		);
		expect(failure).toContain("EG023");
		expect(failure).toContain("envguard-allow");
		expect(failure).not.toContain(secret);
		await expect(s.repo.git(["rev-parse", "HEAD"])).rejects.toThrow();

		await s.repo.git(["add", "."]);
		await s.repo.git(["commit", "-m", "add"]);
		expect(await s.repo.git(["log", "--format=%s"])).toBe("add\n");
	});

	it("installed hook also guards linked worktrees and commit -a", async () => {
		const s = await session();
		await s.repo.writeFile("notes.env.example", "API_TOKEN=\n");
		await s.repo.git(["add", "."]);
		await s.repo.git(["commit", "-m", "first"]);
		const tree = path.join(s.repo.dir, "linked");
		await s.repo.git(["worktree", "add", tree, "-b", "side"]);
		expect(
			(await s.run("install", { cwd: tree, command: SOURCE_CLI })).code,
		).toBe(0);
		await fs.stat(s.hookPath);

		await s.repo.writeFile(
			"linked/notes.env.example",
			`API_TOKEN=${fakeToken("base64", 40)}\n`,
		);
		await expect(
			s.repo.git(["-C", tree, "commit", "-a", "-m", "leak"]),
		).rejects.toThrow("EG023");
	});
});

describe("cli hook", () => {
	it("exits 2 outside a repository and without git", async () => {
		const outside = createMemoryIo({ isRepo: false });
		expect(await main(["hook", "install"], outside)).toBe(2);
		expect(outside.err.join("")).toContain("not a git repository");

		const noGit = createMemoryIo();
		noGit.git.isRepo = async () => {
			throw new Error("git is not installed");
		};
		expect(await main(["hook", "uninstall"], noGit)).toBe(2);
		expect(noGit.err.join("")).toContain("git is unavailable");
	});

	it("reads install, uninstall and --force from the command line", async () => {
		const io = createMemoryIo({
			files: { "/workspace/.git/hooks/pre-commit": FOREIGN },
		});
		const hook = () => io.files.get("/workspace/.git/hooks/pre-commit");
		expect(await main(["hook", "install"], io)).toBe(2);
		expect(hook()).toBe(FOREIGN);
		expect(await main(["hook", "--force", "install"], io)).toBe(0);
		expect(hook()).toContain(HOOK_MARKER);
		expect(await main(["hook", "uninstall"], io)).toBe(0);
		expect(hook()).toBeUndefined();
	});

	it("explains wrong usage and exits 2", async () => {
		for (const args of [
			[],
			["remove"],
			["install", "uninstall"],
			["install", "--global"],
		]) {
			const io = createMemoryIo();
			expect(await main(["hook", ...args], io)).toBe(2);
			expect(io.err.join("")).toContain("envguard hook install|uninstall");
		}
		const help = createMemoryIo();
		expect(await main(["hook", "--help"], help)).toBe(0);
		expect(help.out.join("")).toContain("envguard hook uninstall");
	});
});

describe("pre-commit framework", () => {
	it("offers the hook envguard-scan with the staged file names", async () => {
		const text = await fs.readFile(".pre-commit-hooks.yaml", "utf8");
		expect(text).toContain("- id: envguard-scan\n");
		expect(text).toContain("  entry: envguard scan --\n");
		expect(text).toContain("  language: node\n");
		expect(text).toContain("  pass_filenames: true\n");
	});
});
