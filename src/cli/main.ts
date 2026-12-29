import { VERSION } from "../index.ts";
import { sanitizeText } from "../report/sanitize.ts";
import {
	CHECK_HELP,
	GENERAL_HELP,
	GENERATE_HELP,
	HOOK_HELP,
	INIT_HELP,
	parseArgs,
	SCAN_HELP,
} from "./args.ts";
import { runCheck } from "./commands/check.ts";
import { runGenerate } from "./commands/generate.ts";
import { runHook } from "./commands/hook.ts";
import { runInit } from "./commands/init.ts";
import { runScan } from "./commands/scan.ts";
import type { Io } from "./io.ts";

export async function main(argv: readonly string[], io: Io): Promise<number> {
	const parsed = parseArgs(argv);

	switch (parsed.kind) {
		case "version":
			io.stdout(`envguard ${VERSION}\n`);
			return 0;
		case "help":
			io.stdout(
				parsed.command === "check"
					? CHECK_HELP
					: parsed.command === "scan"
						? SCAN_HELP
						: parsed.command === "generate"
							? GENERATE_HELP
							: parsed.command === "init"
								? INIT_HELP
								: parsed.command === "hook"
									? HOOK_HELP
									: GENERAL_HELP,
			);
			return 0;
		case "error":
			io.stderr(sanitizeText(parsed.message, { preserveNewlines: true }));
			return 2;
		case "check":
			return runCheck(parsed.options, io);
		case "scan":
			return runScan(parsed.options, io);
		case "generate":
			return runGenerate(parsed.options, io);
		case "init":
			return runInit(parsed.options, io);
		case "hook":
			return runHook(parsed.options, io);
	}
}
