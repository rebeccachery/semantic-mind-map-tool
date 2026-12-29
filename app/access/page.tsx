import type { Metadata } from "next";
import Link from "next/link";
import { getAccessConfig, safeNextPath } from "@/lib/access";
import AccessForm from "./AccessForm";

export const metadata: Metadata = {
  title: "Enter invite code · Semantic Audio Map",
};

// Reads env at request time, so the gate can be switched on without a rebuild.
export const dynamic = "force-dynamic";

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(Array.isArray(next) ? next[0] : next);
  const gate = getAccessConfig().state;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Semantic Audio Map
      </h1>
      {gate === "off" ? (
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          No invite code is needed here.{" "}
          <Link href={nextPath} className="underline underline-offset-2">
            Go to the app
          </Link>
        </p>
      ) : gate === "misconfigured" ? (
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          This app isn&apos;t set up for visitors yet.
        </p>
      ) : (
        <>
          <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
            This app is in a private beta. Enter your invite code to continue.
          </p>
          <AccessForm nextPath={nextPath} />
          <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
            No code?{" "}
            <Link href="/demo" className="underline underline-offset-2">
              Explore a sample map
            </Link>
          </p>
        </>
      )}
      <p className="mt-8 text-xs text-zinc-500 dark:text-zinc-400">
        <Link href="/privacy" className="underline underline-offset-2">
          Privacy
        </Link>
      </p>
    </main>
  );
}
