import type { Metadata } from "next";
import Link from "next/link";
import { EntryPage } from "@/components/shell/EntryPage";
import { buttonClass } from "@/components/classes";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <EntryPage>
      <h1 className="text-[28px]">Page not found</h1>
      <p>There&apos;s nothing at this address.</p>
      <div>
        <Link href="/" className={buttonClass.primary}>
          Go to your week
        </Link>
      </div>
    </EntryPage>
  );
}
