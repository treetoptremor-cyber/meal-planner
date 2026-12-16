import type { Metadata } from "next";
import { SavePage } from "@/components/library/SavePage";

export const metadata: Metadata = { title: "Save a recipe" };

/**
 * Where the save button lands. It opens without a login and holds no library data: it keeps
 * what the button sent in the browser and hands it to the API, which asks for a session.
 */
export default function Page() {
  return <SavePage />;
}
