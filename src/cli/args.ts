import type { CheckOptions } from "./commands/check.ts";
import type { GenerateOptions } from "./commands/generate.ts";
import type { HookOptions } from "./commands/hook.ts";
import type { InitOptions } from "./commands/init.ts";
import type { ScanCommandOptions } from "./commands/scan.ts";

export type ParsedCommand =
	| { kind: "version" }
	| { kind: "help"; command?: string }
	| { kind: "check"; options: CheckOptions }
	| { kind: "scan"; options: ScanCommandOptions }
	| { kind: "generate"; options: GenerateOptions }
	| { kind: "init"; options: InitOptions }
	| { kind: "hook"; options: HookOptions }
	| { kind: "error"; message: string };

const VALID_FORMATS = new Set(["text", "json", "github"]);

export const GENERAL_HELP = `envguard - validate .env files, detect drift, and catch leaked secrets

Usage:
  envguard <command> [options]

Commands:
  check      Validate .env against a schema, check drift, scan secrets
  scan       Scan files or staged git blobs for secrets
  generate   Generate typed env accessors from a schema
  init       Create a starter schema from an existing .env.example
  hook       Install or uninstall git pre-commit hooks

Options:
  --version  Print version and exit
  --help     Show this help message

Examples:
  envguard check
  envguard check --schema env.schema.json --strict

Exit codes:
  0  No errors (and warnings <= --max-warnings)
  1  Validation or secret errors found, or warnings exceeded
  2  Usage error or invalid/missing schema
`;

export const CHECK_HELP = `envguard check - validate .env against a schema

Usage:
  envguard check [options]

Options:
  --schema <path>        Path to schema file (default: auto-discover)
  --env <path>           Path to .env file (default: .env)
  --example <path>       Path to .env.example file (default: .env.example)
  --from-process         Validate process environment instead of a file
  --strict               Treat extra keys (EG002) as errors
  --no-drift             Skip drift checks (EG010-EG012)
  --no-secrets           Skip secret scanning (EG020-EG023)
  --format <fmt>         Output format: text, json, github (default: text)
  --max-warnings <n>     Fail if warnings exceed N (default: unlimited)
  --quiet                Suppress notices and warnings in text output
  --help                 Show this help message

Examples:
  envguard check
  envguard check --from-process --format json

Exit codes:
  0  No errors (and warnings <= --max-warnings)
  1  Validation or secret errors found, or warnings exceeded
  2  Usage error or invalid/missing schema
`;

export const SCAN_HELP = `envguard scan - scan files or staged git blobs for secrets

Usage:
  envguard scan [files...] [options]

Options:
  --staged               Scan staged git blobs instead of files
  --format <fmt>         Output format: text, json, github (default: text)
  --help                 Show this help message

Examples:
  envguard scan .env.example config.ts
  envguard scan --staged

Exit codes:
  0  No secrets found
  1  Secret findings detected
  2  Usage error, unreadable file, or not a git repository
`;

export const GENERATE_HELP = `envguard generate - generate typed env accessors from a schema

Usage:
  envguard generate [--schema <path>] --out <path> [--check]

Options:
  --schema <path>        Path to schema file (default: auto-discover)
  --out <path>           Output TypeScript file path (required)
  --check                Exit 1 if the output file is missing or stale
  --help                 Show this help message

Examples:
  envguard generate --out src/env.ts
  envguard generate --schema env.schema.json --out src/env.ts --check

Exit codes:
  0  File written (or up-to-date with --check)
  1  File is missing or stale (with --check)
  2  Usage error, invalid/missing schema, or missing output directory
`;

function usageError(what: string, how: string, helpCmd: string): ParsedCommand {
	return {
		kind: "error",
		message: `${what}\n${how}\nRun '${helpCmd}' for usage.\n`,
	};
}

function parseCheckArgs(args: readonly string[]): ParsedCommand {
	const options: CheckOptions = {
		env: ".env",
		example: ".env.example",
		fromProcess: false,
		strict: false,
		noDrift: false,
		noSecrets: false,
		format: "text",
		quiet: false,
	};

	for (let i = 0; i < args.length; i++) {
		const raw = args[i];
		if (raw === undefined) continue;
		if (raw === "--help" || raw === "-h") {
			return { kind: "help", command: "check" };
		}

		const eqIdx = raw.indexOf("=");
		const flag = eqIdx === -1 ? raw : raw.slice(0, eqIdx);
		const inlineVal = eqIdx === -1 ? undefined : raw.slice(eqIdx + 1);

		const takeValue = (): string | null => {
			if (inlineVal !== undefined) return inlineVal;
			if (i + 1 >= args.length) return null;
			i++;
			return args[i] ?? null;
		};

		switch (flag) {
			case "--schema": {
				const val = takeValue();
				if (val === null) {
					return usageError(
						"error: --schema requires a path",
						"Usage: envguard check --schema <path>",
						"envguard check --help",
					);
				}
				options.schema = val;
				break;
			}
			case "--env": {
				const val = takeValue();
				if (val === null) {
					return usageError(
						"error: --env requires a path",
						"Usage: envguard check --env <path>",
						"envguard check --help",
					);
				}
				options.env = val;
				break;
			}
			case "--example": {
				const val = takeValue();
				if (val === null) {
					return usageError(
						"error: --example requires a path",
						"Usage: envguard check --example <path>",
						"envguard check --help",
					);
				}
				options.example = val;
				break;
			}
			case "--format": {
				const val = takeValue();
				if (val === null || !VALID_FORMATS.has(val)) {
					return usageError(
						`error: invalid --format${val !== null ? `: ${val}` : ""}`,
						"Usage: envguard check --format text|json|github",
						"envguard check --help",
					);
				}
				options.format = val as "text" | "json" | "github";
				break;
			}
			case "--max-warnings": {
				const val = takeValue();
				if (val === null || !/^\d+$/.test(val)) {
					return usageError(
						`error: --max-warnings must be a non-negative integer`,
						"Usage: envguard check --max-warnings <n>",
						"envguard check --help",
					);
				}
				options.maxWarnings = Number.parseInt(val, 10);
				break;
			}
			case "--from-process":
				options.fromProcess = true;
				break;
			case "--strict":
				options.strict = true;
				break;
			case "--no-drift":
				options.noDrift = true;
				break;
			case "--no-secrets":
				options.noSecrets = true;
				break;
			case "--quiet":
				options.quiet = true;
				break;
			default:
				if (flag.startsWith("-")) {
					return usageError(
						`error: unknown option '${flag}'`,
						"Usage: envguard check [options]",
						"envguard check --help",
					);
				}
				return usageError(
					`error: unexpected argument '${raw}'`,
					"Usage: envguard check [options]",
					"envguard check --help",
				);
		}
	}

	return { kind: "check", options };
}

function parseScanArgs(args: readonly string[]): ParsedCommand {
	const options: ScanCommandOptions = {
		files: [],
		staged: false,
		format: "text",
	};
	let endOfOptions = false;

	for (let i = 0; i < args.length; i++) {
		const raw = args[i];
		if (raw === undefined) continue;

		if (endOfOptions) {
			options.files.push(raw);
			continue;
		}
		if (raw === "--") {
			endOfOptions = true;
			continue;
		}
		if (raw === "--help" || raw === "-h") {
			return { kind: "help", command: "scan" };
		}

		const eqIdx = raw.indexOf("=");
		const flag = eqIdx === -1 ? raw : raw.slice(0, eqIdx);
		const inlineVal = eqIdx === -1 ? undefined : raw.slice(eqIdx + 1);

		if (flag === "--staged") {
			options.staged = true;
			continue;
		}
		if (flag === "--format") {
			let val: string | null = null;
			if (inlineVal !== undefined) {
				val = inlineVal;
			} else if (i + 1 < args.length) {
				i++;
				val = args[i] ?? null;
			}
			if (val === null || !VALID_FORMATS.has(val)) {
				return usageError(
					`error: invalid --format${val !== null ? `: ${val}` : ""}`,
					"Usage: envguard scan --format text|json|github",
					"envguard scan --help",
				);
			}
			options.format = val as "text" | "json" | "github";
			continue;
		}
		if (raw.startsWith("-")) {
			return usageError(
				`error: unknown option '${flag}'`,
				"Usage: envguard scan [files...] [--staged] [--format text|json|github]",
				"envguard scan --help",
			);
		}
		options.files.push(raw);
	}

	if (options.staged && options.files.length > 0) {
		return usageError(
			"error: cannot pass files together with --staged",
			"Usage: envguard scan [files...] | envguard scan --staged",
			"envguard scan --help",
		);
	}
	if (!options.staged && options.files.length === 0) {
		return usageError(
			"error: missing file argument(s) or --staged",
			"Usage: envguard scan [files...] | envguard scan --staged",
			"envguard scan --help",
		);
	}

	return { kind: "scan", options };
}

function parseGenerateArgs(args: readonly string[]): ParsedCommand {
	let schema: string | undefined;
	let out: string | undefined;
	let check = false;

	for (let i = 0; i < args.length; i++) {
		const raw = args[i];
		if (raw === undefined) continue;
		if (raw === "--help" || raw === "-h") {
			return { kind: "help", command: "generate" };
		}
		if (raw === "--check") {
			check = true;
			continue;
		}

		const eqIdx = raw.indexOf("=");
		const flag = eqIdx === -1 ? raw : raw.slice(0, eqIdx);
		const inlineVal = eqIdx === -1 ? undefined : raw.slice(eqIdx + 1);

		const takeValue = (): string | null => {
			if (inlineVal !== undefined) return inlineVal;
			if (i + 1 >= args.length) return null;
			i++;
			return args[i] ?? null;
		};

		if (flag === "--schema") {
			const val = takeValue();
			if (val === null || val === "") {
				return usageError(
					"error: --schema requires a path",
					"Usage: envguard generate [--schema <path>] --out <path> [--check]",
					"envguard generate --help",
				);
			}
			schema = val;
			continue;
		}

		if (flag === "--out") {
			const val = takeValue();
			if (val === null || val === "") {
				return usageError(
					"error: --out requires a path",
					"Usage: envguard generate [--schema <path>] --out <path> [--check]",
					"envguard generate --help",
				);
			}
			out = val;
			continue;
		}

		return usageError(
			`error: unknown option '${flag}'`,
			"Usage: envguard generate [--schema <path>] --out <path> [--check]",
			"envguard generate --help",
		);
	}

	if (out === undefined) {
		return usageError(
			"error: --out is required",
			"Usage: envguard generate [--schema <path>] --out <path> [--check]",
			"envguard generate --help",
		);
	}

	return {
		kind: "generate",
		options: { ...(schema !== undefined ? { schema } : {}), out, check },
	};
}

function parseInitArgs(argv: readonly string[]): ParsedCommand {
	let example = ".env.example";
	let format: "ts" | "json" = "ts";
	let out: string | undefined;
	let force = false;

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === undefined) continue;

		if (arg === "--help" || arg === "-h") {
			return { kind: "help", command: "init" };
		}
		if (arg === "--force") {
			force = true;
			continue;
		}

		if (!arg.startsWith("-")) {
			return usageError(
				`error: unexpected argument '${arg}'`,
				"Usage: envguard init [--example <path>] [--format ts|json] [--out <path>] [--force]",
				"envguard init --help",
			);
		}

		const eq = arg.indexOf("=");
		const flag = eq === -1 ? arg : arg.slice(0, eq);
		const takeValue = (): string | null => {
			if (eq !== -1) return arg.slice(eq + 1);
			if (i + 1 < argv.length) {
				i += 1;
				return argv[i] ?? null;
			}
			return null;
		};

		if (flag === "--example") {
			const val = takeValue();
			if (val === null || val === "") {
				return usageError(
					"error: --example requires a path",
					"Usage: envguard init [--example <path>] [--format ts|json] [--out <path>] [--force]",
					"envguard init --help",
				);
			}
			example = val;
			continue;
		}

		if (flag === "--format") {
			const val = takeValue();
			if (val !== "ts" && val !== "json") {
				return usageError(
					`error: invalid format '${val ?? ""}' (expected ts or json)`,
					"Usage: envguard init [--example <path>] [--format ts|json] [--out <path>] [--force]",
					"envguard init --help",
				);
			}
			format = val;
			continue;
		}

		if (flag === "--out") {
			const val = takeValue();
			if (val === null || val === "") {
				return usageError(
					"error: --out requires a path",
					"Usage: envguard init [--example <path>] [--format ts|json] [--out <path>] [--force]",
					"envguard init --help",
				);
			}
			out = val;
			continue;
		}

		return usageError(
			`error: unknown option '${flag}'`,
			"Usage: envguard init [--example <path>] [--format ts|json] [--out <path>] [--force]",
			"envguard init --help",
		);
	}

	return {
		kind: "init",
		options: {
			example,
			format,
			...(out !== undefined ? { out } : {}),
			force,
		},
	};
}

const HOOK_USAGE = "Usage: envguard hook install|uninstall [--force]";

function parseHookArgs(argv: readonly string[]): ParsedCommand {
	let action: HookOptions["action"] | undefined;
	let force = false;

	for (const arg of argv) {
		if (arg === "--help" || arg === "-h") {
			return { kind: "help", command: "hook" };
		}
		if (arg === "--force") {
			force = true;
		} else if (arg.startsWith("-")) {
			return usageError(
				`error: unknown option '${arg}'`,
				HOOK_USAGE,
				"envguard hook --help",
			);
		} else if (
			action === undefined &&
			(arg === "install" || arg === "uninstall")
		) {
			action = arg;
		} else {
			return usageError(
				`error: unexpected argument '${arg}'`,
				HOOK_USAGE,
				"envguard hook --help",
			);
		}
	}

	if (action === undefined) {
		return usageError(
			"error: say what to do with the hook: install or uninstall",
			HOOK_USAGE,
			"envguard hook --help",
		);
	}
	return { kind: "hook", options: { action, force } };
}

export const HOOK_HELP = `envguard hook - scan staged files for secrets before every commit

Usage:
  envguard hook install [--force]
  envguard hook uninstall [--force]

Options:
  --force                install: replace a hook that envguard did not write
                         uninstall: also remove envguard's hook if it was changed
  --help                 Show this help message

The hook runs 'npx --no-install envguard scan --staged', so envguard must be
installed in the project. It is written to the folder that git uses for hooks,
which core.hooksPath can change.

Examples:
  envguard hook install
  envguard hook uninstall

Exit codes:
  0  Hook installed or removed, or nothing to remove
  2  Usage error, not a git repository, or a hook that envguard did not write
`;

export const INIT_HELP = `envguard init - create a starter schema from an existing .env.example

Usage:
  envguard init [options]

Options:
  --example <path>       Path to .env.example file (default: .env.example)
  --format <fmt>         Output format: ts or json (default: ts)
  --out <path>           Output schema file path
  --force                Overwrite an existing schema file
  --help                 Show this help message

Examples:
  envguard init
  envguard init --format json --out env.schema.json

Exit codes:
  0  Schema file written
  2  Usage error, missing example, or target already exists without --force
`;

export function parseArgs(argv: readonly string[]): ParsedCommand {
	if (argv.length === 0) {
		return { kind: "help" };
	}

	const first = argv[0];
	if (first === "--version") {
		return { kind: "version" };
	}
	if (first === "--help" || first === "-h") {
		return { kind: "help" };
	}
	if (first === "check") {
		return parseCheckArgs(argv.slice(1));
	}
	if (first === "scan") {
		return parseScanArgs(argv.slice(1));
	}
	if (first === "generate") {
		return parseGenerateArgs(argv.slice(1));
	}
	if (first === "init") {
		return parseInitArgs(argv.slice(1));
	}
	if (first === "hook") {
		return parseHookArgs(argv.slice(1));
	}

	return usageError(
		`error: unknown command '${first}'`,
		"Usage: envguard <command> [options]",
		"envguard --help",
	);
}
