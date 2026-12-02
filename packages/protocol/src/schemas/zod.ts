import { z } from "zod";

// CLAUDE.md rule 7 (no eval): Zod 4 compiles object parsers with
// `new Function` unless it runs jitless. Every schema in protocol imports `z`
// from this module, so jitless is set before any schema is built or parsed.
z.config({ jitless: true });

export { z };
