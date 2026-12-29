/**
 * Builds one fake sample per pattern ID at runtime by string concatenation
 * so no secret-shaped literal appears in the repository.
 */
export function fakeSecretForPattern(id: string): string {
	switch (id) {
		case "aws-access-key":
			return ["AK", "IA", "IOSFODNN7EXAMPLE"].join("");
		case "github-pat":
			return ["ghp", "_", "a".repeat(36)].join("");
		case "github-fine-grained-pat":
			return ["github", "_pat_", "b".repeat(82)].join("");
		case "github-token":
			return ["gho", "_", "c".repeat(36)].join("");
		case "stripe-secret-key":
			return ["sk", "_live_", "d".repeat(24)].join("");
		case "stripe-restricted-key":
			return ["rk", "_live_", "e".repeat(24)].join("");
		case "slack-token":
			return ["xoxb", "-", "1234567890", "-", "abcdefghij"].join("");
		case "google-api-key":
			return ["AI", "za", "f".repeat(35)].join("");
		case "anthropic-api-key":
			return ["sk", "-ant-", "g".repeat(24)].join("");
		case "openai-api-key":
			return ["sk", "-proj-", "h".repeat(24)].join("");
		case "private-key":
			return ["-----BEGIN ", "RSA PRIVATE ", "KEY-----"].join("");
		case "jwt":
			return [
				"eyJ",
				"a".repeat(12),
				".",
				"b".repeat(12),
				".",
				"c".repeat(8),
			].join("");
		default:
			throw new Error(`Unknown pattern id: ${id}`);
	}
}

/**
 * A random-looking string with a known entropy: the characters of the alphabet
 * in a fixed mixed order. Truly random samples fall under the limit now and then.
 */
export function fakeToken(kind: "base64" | "hex", length: number): string {
	const alphabet =
		kind === "hex"
			? "0123456789abcdef"
			: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	return Array.from(
		{ length },
		(_, i) => alphabet[(i * 37 + 11) % alphabet.length],
	).join("");
}
