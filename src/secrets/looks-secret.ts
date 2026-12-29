import { isHighEntropy } from "./entropy.ts";
import { matchKnownPattern } from "./patterns.ts";

const URL_CREDENTIALS_RE = /:\/\/[^/\s@]{1,2048}@/;

/** True when a value must not be repeated in a message, whatever the schema says about it. */
export function looksSecret(value: string): boolean {
	return (
		matchKnownPattern(value) !== null ||
		isHighEntropy(value.trim()) ||
		URL_CREDENTIALS_RE.test(value)
	);
}

/** True when a variable name is more likely a piece of a key, as in a pasted private key. */
export function nameLooksSecret(name: string): boolean {
	return (
		looksSecret(name) &&
		(matchKnownPattern(name) !== null ||
			(/[a-z]/.test(name) && /[A-Z]/.test(name) && /[0-9]/.test(name)))
	);
}
