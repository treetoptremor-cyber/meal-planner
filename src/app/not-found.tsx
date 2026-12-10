import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-3 px-5 py-8">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p>There&apos;s nothing at this address.</p>
      <Link href="/" className="flex min-h-12 items-center rounded-lg bg-emerald-700 px-4 font-semibold text-white">
        Go to your week
      </Link>
    </main>
  );
}
