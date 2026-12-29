import * as path from "node:path";
import type { Io } from "../../src/cli/io.ts";
import type { GitPort } from "../../src/secrets/git.ts";

export type { GitPort, Io };

export interface MemoryIoOptions {
	cwd?: string;
	env?: Record<string, string | undefined>;
	files?: Record<string, string>;
	tracked?: readonly string[];
	staged?: Record<string, string>;
	isRepo?: boolean;
	isTTY?: boolean;
}

export interface MemoryIo extends Io {
	files: Map<string, string>;
	out: string[];
	err: string[];
}

export function createMemoryIo(options: MemoryIoOptions = {}): MemoryIo {
	const cwd = options.cwd ?? "/workspace";
	const files = new Map<string, string>(Object.entries(options.files ?? {}));
	const tracked = new Set<string>(options.tracked ?? []);
	const staged = new Map<string, string>(Object.entries(options.staged ?? {}));
	const isRepo = options.isRepo ?? true;
	const out: string[] = [];
	const err: string[] = [];

	return {
		cwd,
		env: { ...(options.env ?? {}) },
		files,
		out,
		err,
		isTTY: options.isTTY ?? false,
		stdout(s: string): void {
			out.push(s);
		},
		stderr(s: string): void {
			err.push(s);
		},
		async readFile(p: string): Promise<string | null> {
			return files.get(p) ?? null;
		},
		async writeFile(p: string, s: string): Promise<void> {
			files.set(p, s);
		},
		async fileKind(p: string): Promise<"missing" | "file" | "other"> {
			return files.has(p) ? "file" : "missing";
		},
		async writeExecutable(p: string, s: string): Promise<void> {
			files.set(p, s);
		},
		async removeFile(p: string): Promise<void> {
			files.delete(p);
		},
		git: {
			async isRepo(): Promise<boolean> {
				return isRepo;
			},
			async trackedFiles(): Promise<string[]> {
				return [...tracked];
			},
			async stagedFiles(): Promise<string[]> {
				return [...staged.keys()];
			},
			async readStaged(filePath: string): Promise<string> {
				const content = staged.get(filePath);
				if (content === undefined) {
					throw new Error(`not staged: ${filePath}`);
				}
				return content;
			},
			async hooksDir(): Promise<string> {
				return path.posix.join(cwd, ".git/hooks");
			},
			async hooksAreShared(): Promise<boolean> {
				return false;
			},
		},
	};
}
