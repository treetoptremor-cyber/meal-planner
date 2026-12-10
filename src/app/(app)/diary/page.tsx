import { Diary } from "@/components/intake/Diary";
import { requireSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function DiaryPage() {
  await requireSession();
  return <Diary />;
}
