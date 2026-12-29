import type { CheckOptions } from "./commands/check.ts";

export type ParsedCommand =
	| { kind: "version" }
	| { kind: "help"; command?: string }
	| { kind: "check"; options: CheckOptions }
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

	return usageError(
		`error: unknown command '${first}'`,
		"Usage: envguard <command> [options]",
		"envguard --help",
	);
}
