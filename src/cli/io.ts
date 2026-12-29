import {
	chmod,
	lstat,
	mkdir,
	readFile,
	rename,
	rm,
	unlink,
	writeFile,
} from "node:fs/promises";
import * as path from "node:path";
import { createGit, type GitPort } from "../secrets/git.ts";

export interface Io {
	cwd: string;
	env: Record<string, string | undefined>;
	stdout(s: string): void;
	stderr(s: string): void;
	readFile(p: string): Promise<string | null>;
	writeFile(p: string, s: string): Promise<void>;
	/** `other` is anything but a regular file; a symbolic link is not followed. */
	fileKind(p: string): Promise<"missing" | "file" | "other">;
	/** Replaces `p` in one step (never writes through a link), mode 0755, and makes its folder. */
	writeExecutable(p: string, s: string): Promise<void>;
	removeFile(p: string): Promise<void>;
	git: GitPort;
	isTTY: boolean;
}

export function createNodeIo(cwd: string = process.cwd()): Io {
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
		async fileKind(p: string): Promise<"missing" | "file" | "other"> {
			try {
				return (await lstat(p)).isFile() ? "file" : "other";
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code === "ENOENT") {
					return "missing";
				}
				throw err;
			}
		},
		async writeExecutable(p: string, s: string): Promise<void> {
			await mkdir(path.dirname(p), { recursive: true });
			const temp = `${p}.envguard-${process.pid}.tmp`;
			try {
				await writeFile(temp, s, { encoding: "utf8", flag: "wx", mode: 0o755 });
				// The umask can take bits away from the mode above.
				await chmod(temp, 0o755);
				await rename(temp, p);
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
					await rm(temp, { force: true });
				}
				throw err;
			}
		},
		async removeFile(p: string): Promise<void> {
			await unlink(p);
		},
		git: createGit(cwd),
		isTTY: Boolean(process.stdout.isTTY),
	};
}
