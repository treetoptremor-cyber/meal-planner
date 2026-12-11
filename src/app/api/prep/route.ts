import { apiRoute } from "@/lib/api";
import { getPrepState } from "@/lib/prep/store";
import { weekOf } from "@/lib/prep/validation";

export const GET = apiRoute(async (request) => getPrepState(weekOf(request)));
