import * as nodeModule from "node:module";
import { register } from "node:module";

interface ModuleWithHooks {
	registerHooks?: (hooks: {
		resolve: (
			specifier: string,
			context: unknown,
			nextResolve: (specifier: string, context: unknown) => unknown,
		) => unknown;
	}) => void;
}

let registered = false;

function getPackageEntryUrl(): string {
	const ext = import.meta.url.endsWith(".ts") ? "ts" : "js";
	return new URL(`../index.${ext}`, import.meta.url).href;
}

/**
 * Registers a Node module resolve hook once per process so that schemas
 * importing `"envguard"` resolve to the currently running copy of this package.
 */
export function ensureResolveHook(): void {
	if (registered) return;
	registered = true;

	const entryUrl = getPackageEntryUrl();
	const mod = nodeModule as ModuleWithHooks;

	if (typeof mod.registerHooks === "function") {
		mod.registerHooks({
			resolve(specifier, context, nextResolve) {
				if (specifier === "envguard") {
					return { shortCircuit: true, url: entryUrl };
				}
				return nextResolve(specifier, context);
			},
		});
		return;
	}

	const hookCode = `export function resolve(specifier, context, nextResolve) {
  if (specifier === "envguard") {
    return { shortCircuit: true, url: ${JSON.stringify(entryUrl)} };
  }
  return nextResolve(specifier, context);
}`;
	const hookUrl = `data:text/javascript,${encodeURIComponent(hookCode)}`;
	register(hookUrl, import.meta.url);
}
