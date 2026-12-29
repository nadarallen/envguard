import { VERSION } from "../index.ts";
import { CHECK_HELP, GENERAL_HELP, parseArgs, SCAN_HELP } from "./args.ts";
import { runCheck } from "./commands/check.ts";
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
						: GENERAL_HELP,
			);
			return 0;
		case "error":
			io.stderr(parsed.message);
			return 2;
		case "check":
			return runCheck(parsed.options, io);
		case "scan":
			return runScan(parsed.options, io);
	}
}
