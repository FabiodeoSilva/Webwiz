import { z } from "./zod.js";

// Zod's string .max() counts Unicode code points; ADR-001 counts UTF-16 code
// units (the unit of JS strings and DOM Ranges), so measure with .length.
export const utf16Max = (max: number) =>
  z.string().refine((s) => s.length <= max, { message: `At most ${max} UTF-16 code units` });

/** An identifier that can't carry free text: 1 to 64 letters, digits, ':', '_' or '-'. */
export const token = () => z.string().regex(/^[A-Za-z0-9:_-]{1,64}$/);
