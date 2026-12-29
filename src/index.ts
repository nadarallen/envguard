export const VERSION = "0.1.0";
export { type CheckDriftInput, checkDrift } from "./drift/drift.ts";
export { generateAccessor } from "./generate/accessor.ts";
export {
	inferSchema,
	renderSchemaJson,
	renderSchemaTs,
} from "./init/infer.ts";
export {
	type Entry,
	lastValue,
	type ParsedFile,
	parseDotenv,
	type QuoteKind,
} from "./parse/dotenv.ts";
export type {
	Diagnostic,
	RuleCode,
	Severity,
} from "./report/diagnostic.ts";
export {
	type CreateEnvOptions,
	createEnv,
	EnvValidationError,
} from "./runtime/create-env.ts";
export {
	Builder,
	defineSchema,
	e,
	type InferEnv,
	type TypedSchema,
} from "./schema/builders.ts";
export { compileJsonSchema } from "./schema/json.ts";
export { loadSchema } from "./schema/load.ts";
export {
	type JsonValue,
	type Schema,
	SchemaError,
	type VarSpec,
	type VarType,
} from "./schema/model.ts";
export {
	createGit,
	type GitPort,
	trackedEnvFindings,
} from "./secrets/git.ts";
export {
	checkSkippable,
	type ScanMode,
	type ScanOptions,
	type SkipReason,
	scanParsed,
	scanText,
} from "./secrets/scan.ts";
export { type CoerceResult, coerce } from "./validate/formats.ts";
export {
	type Source,
	type ValidateOptions,
	type ValidateResult,
	validate,
} from "./validate/validate.ts";
