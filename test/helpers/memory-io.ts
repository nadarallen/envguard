export interface GitPort {
	isTracked(path: string): Promise<boolean>;
	stagedFiles(): Promise<string[]>;
	readStaged(path: string): Promise<string | null>;
}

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

export interface MemoryIoOptions {
	cwd?: string;
	env?: Record<string, string | undefined>;
	files?: Record<string, string>;
	tracked?: readonly string[];
	staged?: Record<string, string>;
	isTTY?: boolean;
}

export interface MemoryIo extends Io {
	files: Map<string, string>;
	out: string[];
	err: string[];
}

export function createMemoryIo(options: MemoryIoOptions = {}): MemoryIo {
	const files = new Map<string, string>(Object.entries(options.files ?? {}));
	const tracked = new Set<string>(options.tracked ?? []);
	const staged = new Map<string, string>(Object.entries(options.staged ?? {}));
	const out: string[] = [];
	const err: string[] = [];

	return {
		cwd: options.cwd ?? "/workspace",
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
		git: {
			async isTracked(path: string): Promise<boolean> {
				return tracked.has(path);
			},
			async stagedFiles(): Promise<string[]> {
				return [...staged.keys()];
			},
			async readStaged(path: string): Promise<string | null> {
				return staged.get(path) ?? null;
			},
		},
	};
}
