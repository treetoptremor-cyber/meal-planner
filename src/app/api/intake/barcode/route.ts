import { apiRoute, readBody } from "@/lib/api";
import { logProduct } from "@/lib/intake/barcode";
import { barcodeLogBody } from "@/lib/intake/validation";

/** Adds a packaged food to the diary. */
export const POST = apiRoute(async (request) => logProduct(await readBody(request, barcodeLogBody)));
