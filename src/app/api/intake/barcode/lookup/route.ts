import { apiRoute, readBody } from "@/lib/api";
import { findProduct } from "@/lib/intake/barcode";
import { barcodeLookupBody } from "@/lib/intake/validation";

/** What a barcode number is, before anything is logged. */
export const POST = apiRoute(async (request) => ({ product: await findProduct((await readBody(request, barcodeLookupBody)).code) }));
