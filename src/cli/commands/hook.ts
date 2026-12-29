import * as path from "node:path";
import { sanitizeText } from "../../report/sanitize.ts";
import type { Io } from "../io.ts";
import { toRelativePosix } from "./shared.ts";

export interface HookOptions {
	action: "install" | "uninstall";
	force: boolean;
}

export const HOOK_MARKER = "# envguard-hook v1";
const DEFAULT_COMMAND = "npx --no-install envguard";

/**
 * Builds the text of the pre-commit hook. `command` is a parameter and not an
 * environment variable, so that nothing outside the hook file decides what an
 * installed hook runs.
 */
export function renderHook(command: string = DEFAULT_COMMAND): string {
	return `#!/bin/sh\n${HOOK_MARKER}\n${command} scan --staged || exit 1\n`;
}

/**
 * - `missing`: nothing there
 * - `current`: exactly the hook envguard writes
 * - `edited`: carries the marker, but somebody changed it
 * - `foreign`: another tool's or a hand-written hook, a link or a folder
 */
type HookState = "missing" | "current" | "edited" | "foreign";

async function readHookState(
	hookPath: string,
	expected: string,
	io: Io,
): Promise<HookState> {
	const kind = await io.fileKind(hookPath);
	if (kind === "missing") return "missing";
	if (kind === "other") return "foreign";
	const text = await io.readFile(hookPath);
	if (text === null) return "missing";
	if (text === expected) return "current";
	return text.split(/\r?\n/).includes(HOOK_MARKER) ? "edited" : "foreign";
}

const STATE_REASON = {
	edited: "was changed after envguard wrote it",
	foreign: "was not written by envguard",
} as const;

export async function runHook(
	opts: HookOptions,
	io: Io,
	command?: string,
): Promise<number> {
	let hookPath: string;
	try {
		if (!(await io.git.isRepo())) {
			io.stderr("error: not a git repository\n");
			return 2;
		}
		hookPath = path.join(await io.git.hooksDir(), "pre-commit");
	} catch {
		io.stderr("error: git is unavailable\n");
		return 2;
	}

	const shown = sanitizeText(toRelativePosix(io.cwd, hookPath));
	const expected = renderHook(command);
	try {
		const state = await readHookState(hookPath, expected, io);
		return opts.action === "install"
			? await install(state, hookPath, shown, expected, opts.force, io)
			: await uninstall(state, hookPath, shown, opts.force, io);
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code ?? "unknown error";
		io.stderr(`error: cannot ${opts.action} ${shown} (${code})\n`);
		return 2;
	}
}

async function install(
	state: HookState,
	hookPath: string,
	shown: string,
	expected: string,
	force: boolean,
	io: Io,
): Promise<number> {
	if ((state === "foreign" || state === "edited") && !force) {
		io.stderr(
			`error: ${shown} ${STATE_REASON[state]}, so it stays as it is\n` +
				"Add 'envguard scan --staged || exit 1' to it yourself, or replace it with --force.\n",
		);
		return 2;
	}
	// Written again when it is current, too: that repairs a lost execute bit.
	await io.writeExecutable(hookPath, expected);
	io.stdout(
		state === "current"
			? `Pre-commit hook is already installed: ${shown}\n`
			: `Installed the pre-commit hook: ${shown}\nEvery commit is now scanned for secrets.\n`,
	);
	if (await io.git.hooksAreShared()) {
		io.stdout(
			"Note: core.hooksPath points outside this repository, so the hook runs in every repository that uses this folder.\n" +
				"Commits fail in those that do not have envguard installed.\n",
		);
	}
	return 0;
}

async function uninstall(
	state: HookState,
	hookPath: string,
	shown: string,
	force: boolean,
	io: Io,
): Promise<number> {
	if (state === "missing") {
		io.stdout("No pre-commit hook is installed.\n");
		return 0;
	}
	if (state === "foreign") {
		io.stderr(
			`error: ${shown} ${STATE_REASON.foreign}, so it stays as it is\n`,
		);
		return 2;
	}
	if (state === "edited" && !force) {
		io.stderr(
			`error: ${shown} ${STATE_REASON.edited}, so it stays as it is\n` +
				"Remove your own lines first, or remove the whole file with --force.\n",
		);
		return 2;
	}
	await io.removeFile(hookPath);
	io.stdout(`Removed the pre-commit hook: ${shown}\n`);
	return 0;
}
