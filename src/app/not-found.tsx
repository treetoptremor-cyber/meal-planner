import Link from "next/link";
import { SunMark } from "@/components/art";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-3 px-5 py-8">
      <SunMark className="size-10" />
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p>There&apos;s nothing at this address.</p>
      <Link href="/" className="paint-leaf flex min-h-12 items-center px-5 font-semibold tracking-wide">
        Go to your week
      </Link>
    </main>
  );
}
