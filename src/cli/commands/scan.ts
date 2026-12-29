import * as path from "node:path";
import {
	type Diagnostic,
	diag,
	sortDiagnostics,
	summarize,
} from "../../report/diagnostic.ts";
import { formatGithub } from "../../report/github.ts";
import { formatJson } from "../../report/json.ts";
import { sanitizeText } from "../../report/sanitize.ts";
import { formatText } from "../../report/text.ts";
import { checkSkippable, type ScanMode, scanText } from "../../secrets/scan.ts";
import type { Io } from "../io.ts";
import { toRelativePosix, withAnnotationPaths } from "./shared.ts";

export interface ScanCommandOptions {
	files: string[];
	staged: boolean;
	format: "text" | "json" | "github";
}

const EXAMPLE_ENV_NAMES = new Set([
	".env.example",
	".env.sample",
	".env.template",
]);

export function scanModeForFile(filePath: string): ScanMode {
	const base = path.posix.basename(filePath.split(path.sep).join("/"));
	if (
		EXAMPLE_ENV_NAMES.has(base) ||
		base.endsWith(".env.example") ||
		base.endsWith(".env.sample") ||
		base.endsWith(".env.template")
	) {
		return "example";
	}
	if (base === ".env" || base.startsWith(".env.") || base.endsWith(".env")) {
		return "env";
	}
	return "generic";
}

function emitReport(
	diagnostics: Diagnostic[],
	format: ScanCommandOptions["format"],
	io: Io,
): void {
	if (format === "json") {
		io.stdout(formatJson(diagnostics));
	} else if (format === "github") {
		io.stdout(formatGithub(diagnostics));
	} else {
		const useColor =
			io.isTTY && !Object.hasOwn(io.env, "NO_COLOR") && io.env.TERM !== "dumb";
		io.stdout(formatText(diagnostics, { color: useColor }));
	}
}

export async function runScan(
	opts: ScanCommandOptions,
	io: Io,
): Promise<number> {
	const diagnostics: Diagnostic[] = [];
	let skippedCount = 0;
	let hadIoError = false;

	if (opts.staged) {
		let isRepo = false;
		try {
			isRepo = await io.git.isRepo();
		} catch {
			io.stderr("error: git is unavailable\n");
			if (opts.format === "json") {
				io.stdout(formatJson([]));
			}
			return 2;
		}
		if (!isRepo) {
			io.stderr("error: not a git repository\n");
			if (opts.format === "json") {
				io.stdout(formatJson([]));
			}
			return 2;
		}

		const stagedFiles = await io.git.stagedFiles();
		if (stagedFiles.length === 0) {
			if (opts.format === "json") {
				io.stdout(formatJson([]));
			}
			return 0;
		}

		for (const filePath of stagedFiles) {
			const mode = scanModeForFile(filePath);
			if (mode === "env") {
				diagnostics.push(
					diag(
						"EG022",
						`Staged env file "${filePath}" should not be committed to git`,
						{ file: filePath },
					),
				);
			}
			const content = await io.git.readStaged(filePath);
			if (content === null || checkSkippable(content) !== null) {
				skippedCount++;
				continue;
			}
			for (const d of scanText(content, { file: filePath, mode })) {
				diagnostics.push(d);
			}
		}
	} else {
		for (const fileArg of opts.files) {
			const resolved = path.resolve(io.cwd, fileArg);
			const displayPath = toRelativePosix(io.cwd, resolved) || fileArg;
			let content: string | null;
			try {
				content = await io.readFile(resolved);
			} catch {
				io.stderr(`error: cannot read file: ${sanitizeText(fileArg)}\n`);
				hadIoError = true;
				continue;
			}
			if (content === null) {
				io.stderr(`error: file not found: ${sanitizeText(fileArg)}\n`);
				hadIoError = true;
				continue;
			}
			if (checkSkippable(content) !== null) {
				skippedCount++;
				continue;
			}
			const mode = scanModeForFile(displayPath);
			for (const d of scanText(content, { file: displayPath, mode })) {
				diagnostics.push(d);
			}
		}
	}

	if (skippedCount > 0) {
		io.stderr(`notice: skipped ${skippedCount} binary or too-large file(s)\n`);
	}

	const sorted = sortDiagnostics(diagnostics);
	const summary = summarize(sorted);
	emitReport(
		opts.format === "github" && !opts.staged
			? withAnnotationPaths(sorted, io)
			: sorted,
		opts.format,
		io,
	);
	if (
		opts.staged &&
		opts.format === "text" &&
		sorted.some((d) => d.code !== "EG022")
	) {
		io.stderr(
			"If a finding is a false alarm, end that line with the comment '# envguard-allow' and stage it again.\n",
		);
	}

	if (hadIoError) {
		return 2;
	}
	return summary.errors > 0 ? 1 : 0;
}
