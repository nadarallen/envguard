import { preview } from "../report/redact.ts";
import type { VarSpec } from "../schema/model.ts";
import { looksSecret } from "../secrets/looks-secret.ts";

export type CoerceResult =
	{ ok: true; value: unknown } | { ok: false; reason: string };

const INT_RE = /^[+-]?\d+$/;
const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const patternCache = new Map<string, RegExp>();

function getPattern(source: string): RegExp {
	let re = patternCache.get(source);
	if (re === undefined) {
		re = new RegExp(`^(?:${source})$`);
		patternCache.set(source, re);
	}
	return re;
}

/** Something, one "@", and a domain with a dot inside. Takes linear time, unlike one regex for it. */
function isEmail(raw: string): boolean {
	const at = raw.indexOf("@");
	return (
		at > 0 &&
		at === raw.lastIndexOf("@") &&
		!/\s/.test(raw) &&
		raw.slice(at + 2, -1).includes(".")
	);
}

function fail(spec: VarSpec, message: string, raw?: string): CoerceResult {
	if (spec.secret || raw === undefined || looksSecret(raw)) {
		return { ok: false, reason: message };
	}
	return { ok: false, reason: `${message} (got ${preview(raw)})` };
}

function codePointLength(s: string): number {
	let count = 0;
	for (const _ of s) {
		count += 1;
	}
	return count;
}

function coerceBase(spec: VarSpec, raw: string): CoerceResult {
	switch (spec.type) {
		case "string":
			return { ok: true, value: raw };

		case "int": {
			if (!INT_RE.test(raw)) {
				return fail(spec, "expected an integer", raw);
			}
			const n = Number(raw);
			if (!Number.isSafeInteger(n)) {
				return fail(spec, "expected a safe integer", raw);
			}
			return { ok: true, value: n === 0 ? 0 : n };
		}

		case "number": {
			if (!NUMBER_RE.test(raw)) {
				return fail(spec, "expected a finite number", raw);
			}
			const n = Number(raw);
			if (!Number.isFinite(n)) {
				return fail(spec, "expected a finite number", raw);
			}
			return { ok: true, value: n === 0 ? 0 : n };
		}

		case "boolean": {
			const lower = raw.toLowerCase();
			if (
				lower === "true" ||
				lower === "1" ||
				lower === "yes" ||
				lower === "on"
			) {
				return { ok: true, value: true };
			}
			if (
				lower === "false" ||
				lower === "0" ||
				lower === "no" ||
				lower === "off"
			) {
				return { ok: true, value: false };
			}
			return fail(
				spec,
				"expected a boolean (true/false/1/0/yes/no/on/off)",
				raw,
			);
		}

		case "url": {
			let parsed: URL;
			try {
				parsed = new URL(raw);
			} catch {
				return fail(spec, "expected a valid URL", raw);
			}
			if (spec.protocols !== undefined && spec.protocols.length > 0) {
				const proto = parsed.protocol.replace(/:$/, "").toLowerCase();
				const allowed = spec.protocols.map((p) => p.toLowerCase());
				if (!allowed.includes(proto)) {
					return fail(
						spec,
						`URL protocol must be one of: ${allowed.join(", ")}`,
						raw,
					);
				}
			}
			return { ok: true, value: raw };
		}

		case "port": {
			if (!INT_RE.test(raw)) {
				return fail(spec, "expected a port integer (1-65535)", raw);
			}
			const n = Number(raw);
			if (!Number.isInteger(n) || n < 1 || n > 65535) {
				return fail(spec, "expected a port between 1 and 65535", raw);
			}
			return { ok: true, value: n };
		}

		case "email": {
			if (!isEmail(raw)) {
				return fail(spec, "expected a valid email address", raw);
			}
			return { ok: true, value: raw };
		}

		case "enum": {
			const values = spec.values ?? [];
			if (!values.includes(raw)) {
				return fail(spec, `expected one of: ${values.join(", ")}`, raw);
			}
			return { ok: true, value: raw };
		}

		case "json": {
			try {
				return { ok: true, value: JSON.parse(raw) as unknown };
			} catch {
				return fail(spec, "expected valid JSON", raw);
			}
		}
	}
}

export function coerce(spec: VarSpec, raw: string): CoerceResult {
	const base = coerceBase(spec, raw);
	if (!base.ok) {
		return base;
	}

	if (spec.pattern !== undefined) {
		const re = getPattern(spec.pattern);
		if (!re.test(raw)) {
			return fail(spec, `value does not match pattern /${spec.pattern}/`, raw);
		}
	}

	if (spec.min !== undefined || spec.max !== undefined) {
		const isNumeric =
			spec.type === "int" || spec.type === "number" || spec.type === "port";
		const measure = isNumeric ? (base.value as number) : codePointLength(raw);

		if (spec.min !== undefined && measure < spec.min) {
			return fail(
				spec,
				isNumeric ? `must be >= ${spec.min}` : `length must be >= ${spec.min}`,
				raw,
			);
		}
		if (spec.max !== undefined && measure > spec.max) {
			return fail(
				spec,
				isNumeric ? `must be <= ${spec.max}` : `length must be <= ${spec.max}`,
				raw,
			);
		}
	}

	return base;
}
