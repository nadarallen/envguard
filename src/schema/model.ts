export type VarType =
	| "string"
	| "int"
	| "number"
	| "boolean"
	| "url"
	| "port"
	| "email"
	| "enum"
	| "json";

export type JsonValue =
	string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface VarSpec {
	type: VarType;
	required: boolean;
	default?: JsonValue;
	secret: boolean;
	description?: string;
	pattern?: string;
	min?: number;
	max?: number;
	values?: readonly string[];
	protocols?: readonly string[];
}

export interface Schema {
	vars: Record<string, VarSpec>;
	options: { strict: boolean };
}

export const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class SchemaError extends Error {
	readonly path?: string;

	constructor(message: string, path?: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "SchemaError";
		if (path !== undefined) {
			this.path = path;
		}
	}
}
