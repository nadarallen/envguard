export const VERSION = "0.0.0";
export {
	type Entry,
	lastValue,
	type ParsedFile,
	parseDotenv,
	type QuoteKind,
} from "./parse/dotenv.ts";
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
