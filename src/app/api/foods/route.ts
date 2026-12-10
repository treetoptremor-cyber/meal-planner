import { apiRoute } from "@/lib/api";
import { getFoodsState } from "@/lib/nutrition/store";

export const GET = apiRoute(() => getFoodsState());
