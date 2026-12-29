import { execFile } from "node:child_process";
import * as path from "node:path";
import { type Diagnostic, diag } from "../report/diagnostic.ts";

const GIT_TIMEOUT_MS = 10_000;
const GIT_MAX_BUFFER = 10 * 1024 * 1024;
const IGNORED_ENV_BASENAMES = new Set([
	".env.example",
	".env.sample",
	".env.template",
]);

/**
 * Git repository operations.
 * All file paths returned by `trackedFiles` and `stagedFiles`, and accepted by
 * `readStaged`, are relative to the repository root using forward slashes.
 */
export interface GitPort {
	isRepo(): Promise<boolean>;
	trackedFiles(glob: string[]): Promise<string[]>;
	stagedFiles(): Promise<string[]>;
	/** The staged content, or null when it is too large to read. */
	readStaged(filePath: string): Promise<string | null>;
	hooksDir(): Promise<string>;
	/** True when the hooks folder lies outside this repository (a shared `core.hooksPath`). */
	hooksAreShared(): Promise<boolean>;
}

interface ExecGitOptions {
	cwd: string;
	literalPathspecs?: boolean;
}

function execGit(
	args: string[],
	options: ExecGitOptions,
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const env: NodeJS.ProcessEnv = {
			...process.env,
			GIT_OPTIONAL_LOCKS: "0",
		};
		if (options.literalPathspecs) {
			env.GIT_LITERAL_PATHSPECS = "1";
		}

		execFile(
			"git",
			["-c", "core.fsmonitor=false", ...args],
			{
				cwd: options.cwd,
				env,
				shell: false,
				timeout: GIT_TIMEOUT_MS,
				maxBuffer: GIT_MAX_BUFFER,
				encoding: "utf8",
			},
			(err, stdout, stderr) => {
				if (err) {
					const code = (err as NodeJS.ErrnoException).code;
					if (code === "ENOENT") {
						reject(new Error("git is not installed"));
						return;
					}
					reject(new Error(`git ${args[0] ?? "command"} failed`));
					return;
				}
				resolve({ stdout, stderr });
			},
		);
	});
}

function splitNullSeparated(output: string): string[] {
	if (output.length === 0) {
		return [];
	}
	return output.split("\0").filter((entry) => entry.length > 0);
}

/**
 * Creates a GitPort bound to `cwd`.
 */
export function createGit(cwd: string): GitPort {
	return {
		async isRepo(): Promise<boolean> {
			try {
				const { stdout } = await execGit(
					["rev-parse", "--is-inside-work-tree"],
					{ cwd },
				);
				return stdout.trim() === "true";
			} catch (err) {
				if (err instanceof Error && err.message === "git is not installed") {
					throw err;
				}
				return false;
			}
		},

		async trackedFiles(glob: string[]): Promise<string[]> {
			const args = ["ls-files", "--full-name", "-z"];
			if (glob.length > 0) {
				args.push("--", ...glob);
			}
			const { stdout } = await execGit(args, { cwd });
			return splitNullSeparated(stdout);
		},

		async stagedFiles(): Promise<string[]> {
			const { stdout } = await execGit(
				[
					"diff",
					"--cached",
					"--name-only",
					// T: a tracked link that became a regular file is new content.
					"--diff-filter=ACMRT",
					// A submodule is a commit id, not a file with content.
					"--ignore-submodules=all",
					"-z",
				],
				{ cwd },
			);
			return splitNullSeparated(stdout);
		},

		async readStaged(filePath: string): Promise<string | null> {
			const blob = `:0:${filePath}`;
			const options = { cwd, literalPathspecs: true };
			const size = await execGit(["cat-file", "-s", blob], options);
			if (Number(size.stdout) > GIT_MAX_BUFFER) {
				return null;
			}
			return (await execGit(["show", blob], options)).stdout;
		},

		async hooksDir(): Promise<string> {
			const { stdout } = await execGit(["rev-parse", "--git-path", "hooks"], {
				cwd,
			});
			return path.resolve(cwd, stdout.trim());
		},

		async hooksAreShared(): Promise<boolean> {
			try {
				const { stdout } = await execGit(
					[
						"rev-parse",
						"--path-format=absolute",
						"--git-path",
						"hooks",
						"--git-common-dir",
						"--show-toplevel",
					],
					{ cwd },
				);
				const [hooks = "", ...own] = stdout.trim().split(/\r?\n/);
				return own.every((folder) => {
					const rel = path.relative(folder, hooks);
					return rel.split(path.sep)[0] === ".." || path.isAbsolute(rel);
				});
			} catch {
				return false; // Only a hint depends on this, and old git versions lack the option.
			}
		},
	};
}

function isTrackedEnvFile(filePath: string): boolean {
	const base = path.posix.basename(filePath);
	if (base === ".env") {
		return true;
	}
	if (base.startsWith(".env.") && !IGNORED_ENV_BASENAMES.has(base)) {
		return true;
	}
	return false;
}

/**
 * Returns EG022 diagnostics for tracked `.env` and `.env.*` files,
 * excluding `.env.example`, `.env.sample`, and `.env.template`.
 */
export async function trackedEnvFindings(git: GitPort): Promise<Diagnostic[]> {
	const files = await git.trackedFiles([
		".env",
		".env.*",
		"**/.env",
		"**/.env.*",
	]);
	const diagnostics: Diagnostic[] = [];
	for (const file of files) {
		if (isTrackedEnvFile(file)) {
			diagnostics.push(
				diag(
					"EG022",
					`Tracked env file "${file}" should not be committed to git`,
					{ file },
				),
			);
		}
	}
	return diagnostics;
}
