#!/usr/bin/env node
import { createNodeIo } from "./cli/io.ts";
import { main } from "./cli/main.ts";

function ignoreEpipe(err: NodeJS.ErrnoException): void {
	if (err.code !== "EPIPE") {
		throw err;
	}
}

process.stdout.on("error", ignoreEpipe);
process.stderr.on("error", ignoreEpipe);

try {
	const code = await main(process.argv.slice(2), createNodeIo());
	process.exitCode = code;
} catch (err) {
	const msg = err instanceof Error ? err.message : String(err);
	process.stderr.write(`envguard: internal error: ${msg}\n`);
	if (process.env.ENVGUARD_DEBUG === "1" && err instanceof Error && err.stack) {
		process.stderr.write(`${err.stack}\n`);
	}
	process.exitCode = 2;
}
