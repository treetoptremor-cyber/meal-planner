import type { Metadata } from "next";
import { OfflinePage } from "@/components/offline/OfflinePage";

export const metadata: Metadata = { title: "Offline" };
// The same for everyone, so a phone can keep it. The list comes from the phone itself.
export const dynamic = "force-static";

export default function Page() {
  return <OfflinePage />;
}
