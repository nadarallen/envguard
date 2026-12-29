#!/usr/bin/env node
import { VERSION } from "./index.ts";

if (process.argv.includes("--version")) {
	console.log(`envguard ${VERSION}`);
}
