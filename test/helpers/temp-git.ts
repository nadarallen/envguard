import { execFile, execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

export const hasGit: boolean = (() => {
	try {
		execFileSync("git", ["--version"], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
})();

export interface TempGitRepo {
	dir: string;
	git(args: string[]): Promise<string>;
	writeFile(relPath: string, content: string): Promise<string>;
	cleanup(): Promise<void>;
}

function runGit(cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			"git",
			args,
			{
				cwd,
				env: {
					...process.env,
					GIT_CONFIG_GLOBAL: "/dev/null",
					GIT_OPTIONAL_LOCKS: "0",
				},
				encoding: "utf8",
			},
			(err, stdout, stderr) => {
				if (err) {
					reject(
						new Error(`git ${args.join(" ")} failed: ${stderr || err.message}`),
					);
					return;
				}
				resolve(stdout);
			},
		);
	});
}

export async function createTempGitRepo(): Promise<TempGitRepo> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "envguard-git-"));
	await runGit(dir, ["init"]);
	await runGit(dir, ["config", "user.name", "Test User"]);
	await runGit(dir, ["config", "user.email", "test@example.com"]);

	return {
		dir,
		git(args: string[]): Promise<string> {
			return runGit(dir, args);
		},
		async writeFile(relPath: string, content: string): Promise<string> {
			const fullPath = path.join(dir, relPath);
			await fs.mkdir(path.dirname(fullPath), { recursive: true });
			await fs.writeFile(fullPath, content, "utf8");
			return fullPath;
		},
		async cleanup(): Promise<void> {
			await fs.rm(dir, { recursive: true, force: true });
		},
	};
}
