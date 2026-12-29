export interface SecretPattern {
	readonly id: string;
	readonly label: string;
	readonly re: RegExp;
}

/**
 * Known secret patterns in priority order (e.g. sk-ant- before sk-).
 * All patterns are linear-time regexes without nested quantifiers.
 */
export const PATTERNS: readonly SecretPattern[] = [
	{
		id: "aws-access-key",
		label: "AWS Access Key ID",
		re: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Z])/,
	},
	{
		id: "github-pat",
		label: "GitHub Personal Access Token",
		re: /(?<![A-Za-z0-9])ghp_[A-Za-z0-9]{36}(?![A-Za-z0-9])/,
	},
	{
		id: "github-fine-grained-pat",
		label: "GitHub Fine-Grained PAT",
		re: /(?<![A-Za-z0-9])github_pat_[A-Za-z0-9_]{82}(?![A-Za-z0-9_])/,
	},
	{
		id: "github-token",
		label: "GitHub Token",
		re: /(?<![A-Za-z0-9])gh[ousr]_[A-Za-z0-9]{36}(?![A-Za-z0-9])/,
	},
	{
		id: "stripe-secret-key",
		label: "Stripe Live Secret Key",
		re: /(?<![A-Za-z0-9])sk_live_[A-Za-z0-9]{24,}(?![A-Za-z0-9])/,
	},
	{
		id: "stripe-restricted-key",
		label: "Stripe Live Restricted Key",
		re: /(?<![A-Za-z0-9])rk_live_[A-Za-z0-9]{24,}(?![A-Za-z0-9])/,
	},
	{
		id: "slack-token",
		label: "Slack Token",
		re: /(?<![A-Za-z0-9])xox[abprs]-[A-Za-z0-9-]{10,}(?![A-Za-z0-9-])/,
	},
	{
		id: "google-api-key",
		label: "Google API Key",
		re: /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/,
	},
	{
		id: "anthropic-api-key",
		label: "Anthropic API Key",
		re: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/,
	},
	{
		id: "openai-api-key",
		label: "OpenAI API Key",
		re: /(?<![A-Za-z0-9])sk-(?:proj-)?[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/,
	},
	{
		id: "private-key",
		label: "Private Key",
		re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	},
	{
		id: "jwt",
		label: "JWT",
		// The header length is capped, or repeated "eyJ-" takes quadratic time.
		re: /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{10,500}\.[A-Za-z0-9_-]{10,}\./,
	},
];

/**
 * Matches a value against known secret patterns, returning the first match or null.
 */
export function matchKnownPattern(
	s: string,
): { id: string; label: string } | null {
	for (const p of PATTERNS) {
		if (p.re.test(s)) {
			return { id: p.id, label: p.label };
		}
	}
	return null;
}

const PLACEHOLDER_WORD_RE =
	/^(changeme|change_me|xxx+|todo|placeholder|example|dummy|test|secret|password)$/i;
const PLACEHOLDER_ANGLE_RE = /^<.*>$/;
const PLACEHOLDER_VAR_RE = /^\$\{.*\}$/;
const PLACEHOLDER_YOUR_RE = /^your[-_]/i;

/**
 * Returns true if the trimmed value is a recognised placeholder.
 */
export function isPlaceholder(s: string): boolean {
	const trimmed = s.trim();
	return (
		PLACEHOLDER_WORD_RE.test(trimmed) ||
		PLACEHOLDER_ANGLE_RE.test(trimmed) ||
		PLACEHOLDER_VAR_RE.test(trimmed) ||
		PLACEHOLDER_YOUR_RE.test(trimmed)
	);
}
