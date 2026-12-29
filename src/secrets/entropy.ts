/**
 * Computes Shannon entropy in bits per Unicode code point.
 */
export function shannonEntropy(s: string): number {
	const counts = new Map<string, number>();
	let len = 0;
	for (const ch of s) {
		counts.set(ch, (counts.get(ch) ?? 0) + 1);
		len++;
	}
	if (len === 0) return 0;

	let entropy = 0;
	for (const count of counts.values()) {
		const p = count / len;
		entropy -= p * Math.log2(p);
	}
	return entropy === 0 ? 0 : entropy;
}

const HEX_RE = /^[0-9a-fA-F]+$/;
const BASE64_RE = /^[A-Za-z0-9+/=_-]+$/;

/**
 * Classifies a string's character set as hex, base64 (including base64url), or other.
 */
export function charsetOf(s: string): "hex" | "base64" | "other" {
	if (s.length === 0) return "other";
	if (HEX_RE.test(s)) return "hex";
	if (BASE64_RE.test(s)) return "base64";
	return "other";
}

/**
 * Returns true if the string meets the length and entropy thresholds for its charset.
 * The "other" charset is never considered high entropy.
 */
export function isHighEntropy(s: string): boolean {
	const charset = charsetOf(s);
	if (charset === "other") return false;
	if (charset === "hex") {
		return s.length >= 32 && shannonEntropy(s) >= 3.0;
	}
	return s.length >= 20 && shannonEntropy(s) >= 4.5;
}
