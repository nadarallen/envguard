import * as childProcess from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGit, trackedEnvFindings } from "../../src/secrets/git.ts";
import {
	createTempGitRepo,
	hasGit,
	type TempGitRepo,
} from "../helpers/temp-git.ts";

vi.mock("node:child_process", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:child_process")>();
	return {
		...actual,
		execFile: vi.fn(actual.execFile),
	};
});

describe.runIf(hasGit)("git port", () => {
	const repos: TempGitRepo[] = [];
	const tempDirs: string[] = [];

	afterEach(async () => {
		vi.restoreAllMocks();
		while (repos.length > 0) {
			const repo = repos.pop();
			if (repo) {
				await repo.cleanup();
			}
		}
		while (tempDirs.length > 0) {
			const dir = tempDirs.pop();
			if (dir) {
				await fs.rm(dir, { recursive: true, force: true });
			}
		}
	});

	async function makeRepo(): Promise<TempGitRepo> {
		const repo = await createTempGitRepo();
		repos.push(repo);
		return repo;
	}

	it("detects a tracked .env file as EG022", async () => {
		const repo = await makeRepo();
		await repo.writeFile(".env", "A=1\n");
		await repo.git(["add", ".env"]);
		await repo.git(["commit", "-m", "init"]);

		const git = createGit(repo.dir);
		const diags = await trackedEnvFindings(git);

		expect(diags).toHaveLength(1);
		expect(diags[0]?.code).toBe("EG022");
		expect(diags[0]?.severity).toBe("error");
		expect(diags[0]?.file).toBe(".env");
	});

	it("ignores tracked .env.example", async () => {
		const repo = await makeRepo();
		await repo.writeFile(".env.example", "A=1\n");
		await repo.writeFile(".env.sample", "A=1\n");
		await repo.writeFile(".env.template", "A=1\n");
		await repo.git(["add", ".env.example", ".env.sample", ".env.template"]);
		await repo.git(["commit", "-m", "init"]);

		const git = createGit(repo.dir);
		const diags = await trackedEnvFindings(git);

		expect(diags).toEqual([]);
	});

	it("lists staged added and modified files only", async () => {
		const repo = await makeRepo();
		await repo.writeFile("keep.txt", "1\n");
		await repo.writeFile("delete-me.txt", "2\n");
		await repo.git(["add", "keep.txt", "delete-me.txt"]);
		await repo.git(["commit", "-m", "init"]);

		await repo.writeFile("keep.txt", "1-modified\n");
		await repo.writeFile("added.txt", "3\n");
		await repo.git(["add", "keep.txt", "added.txt"]);
		await repo.git(["rm", "delete-me.txt"]);

		const git = createGit(repo.dir);
		const staged = await git.stagedFiles();

		expect(staged.sort()).toEqual(["added.txt", "keep.txt"]);
	});

	it("reads staged content, not the working tree", async () => {
		const repo = await makeRepo();
		await repo.writeFile("app.env", "A=1\n");
		await repo.git(["add", "app.env"]);
		await repo.writeFile("app.env", "A=2\n");

		const git = createGit(repo.dir);
		const content = await git.readStaged("app.env");

		expect(content).toBe("A=1\n");
	});

	it("isRepo is false outside a repository", async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), "envguard-nongit-"));
		tempDirs.push(dir);

		const git = createGit(dir);
		expect(await git.isRepo()).toBe(false);
	});

	it("never invokes a shell", async () => {
		const repo = await makeRepo();
		const spy = vi.mocked(childProcess.execFile);
		spy.mockClear();

		const git = createGit(repo.dir);
		await git.isRepo();

		expect(spy).toHaveBeenCalled();
		for (const call of spy.mock.calls) {
			const options = call[2] as childProcess.ExecFileOptions | undefined;
			expect(Boolean(options?.shell)).toBe(false);
		}
	});

	it("handles file names with spaces and unicode", async () => {
		const repo = await makeRepo();
		const fileName = "config/my env café.env";
		await repo.writeFile(fileName, "KEY=val\n");
		await repo.git(["add", fileName]);

		const git = createGit(repo.dir);
		expect(await git.stagedFiles()).toEqual([fileName]);
		expect(await git.readStaged(fileName)).toBe("KEY=val\n");
	});

	it("works from a subfolder and returns repo-root-relative paths", async () => {
		const repo = await makeRepo();
		await repo.writeFile("sub/.env.local", "X=1\n");
		await repo.git(["add", "sub/.env.local"]);
		await repo.git(["commit", "-m", "init"]);

		const git = createGit(path.join(repo.dir, "sub"));
		const diags = await trackedEnvFindings(git);

		expect(diags).toHaveLength(1);
		expect(diags[0]?.file).toBe("sub/.env.local");
	});

	it("resolves hooksDir() for default and core.hooksPath repos", async () => {
		const repo = await makeRepo();
		const git = createGit(repo.dir);

		const defaultHooks = await git.hooksDir();
		expect(defaultHooks.endsWith(path.join(".git", "hooks"))).toBe(true);

		await repo.git(["config", "core.hooksPath", ".githooks"]);
		const customHooks = await git.hooksDir();
		expect(customHooks.endsWith(".githooks")).toBe(true);
	});
});
