import { readFile, writeFile } from "node:fs/promises";
import { createGit, type GitPort } from "../secrets/git.ts";

export interface Io {
	cwd: string;
	env: Record<string, string | undefined>;
	stdout(s: string): void;
	stderr(s: string): void;
	readFile(p: string): Promise<string | null>;
	writeFile(p: string, s: string): Promise<void>;
	git: GitPort;
	isTTY: boolean;
}

export function createNodeIo(): Io {
	const cwd = process.cwd();
	return {
		cwd,
		env: process.env,
		stdout(s: string): void {
			process.stdout.write(s);
		},
		stderr(s: string): void {
			process.stderr.write(s);
		},
		async readFile(p: string): Promise<string | null> {
			try {
				return await readFile(p, "utf8");
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code === "ENOENT") {
					return null;
				}
				throw err;
			}
		},
		async writeFile(p: string, s: string): Promise<void> {
			await writeFile(p, s, "utf8");
		},
		git: createGit(cwd),
		isTTY: Boolean(process.stdout.isTTY),
	};
}
