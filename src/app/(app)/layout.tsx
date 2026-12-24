import type { ReactNode } from "react";
import { NutritionSource } from "@/components/nutrition/UsdaNote";
import { OfflineSync } from "@/components/offline/OfflineSync";
import { Notebook } from "@/components/shell/Notebook";
import { adapterMode } from "@/lib/adapters/mode";
import { requireSession } from "@/lib/auth/server";

// Every signed-in page goes in this route group.
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return (
    <Notebook>
      <OfflineSync />
      <NutritionSource mock={adapterMode("nutrition") === "mock"}>{children}</NutritionSource>
    </Notebook>
  );
}
