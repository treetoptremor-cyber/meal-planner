// Shared helpers for the Phase 11 unit tests.
import type { PrepBook } from "@/lib/prep/book";

/** A prep book with nothing in it, for checks that don't involve prepped food. */
export const emptyBook: PrepBook = { sources: [], nutrition: new Map(), cooked: new Map() };
