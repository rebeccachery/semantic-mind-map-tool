import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy · Semantic Audio Map",
  description: "What happens to your audio, transcripts and maps.",
};

const PROVIDER = process.env.NEXT_PUBLIC_AI_PROVIDER_NAME || "Groq";
const PROVIDER_POLICY_URL =
  process.env.NEXT_PUBLIC_AI_PROVIDER_PRIVACY_URL ||
  (PROVIDER === "Groq" ? "https://console.groq.com/docs/your-data" : "");

/**
 * Plain-language privacy notice. Review it before launch: add a contact
 * address, and update it if you change providers, add accounts or analytics.
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-12 text-zinc-800 dark:text-zinc-200">
      <Link
        href="/"
        className="text-sm text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-400"
      >
        ← Back to the app
      </Link>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Privacy
      </h1>
      <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
        What happens to your audio, transcripts and maps.
      </p>

      <Section title="What leaves your device">
        <p>
          When you record or upload a memo, the audio is sent through this
          app&apos;s server to {PROVIDER} to be transcribed. The transcript (and,
          when you add to an existing map, your map&apos;s idea labels) is then
          sent to {PROVIDER} to extract ideas. Nothing is sent until you choose
          to use a recording or upload a file.
        </p>
      </Section>

      <Section title="What we keep">
        <p>
          This app has no accounts and no database. We don&apos;t store your
          audio, transcripts or maps on our servers. Server logs record request
          metadata only (timing, sizes, which AI model was used, errors), never
          the content of your audio or transcripts.
        </p>
      </Section>

      <Section title="What the AI provider keeps">
        <p>
          {PROVIDER} processes your audio and transcripts under its own terms.
          {PROVIDER === "Groq" &&
            " Groq states that it does not retain inference inputs or outputs by default, but may log them temporarily (up to 30 days) to troubleshoot reliability problems or investigate abuse."}
          {PROVIDER_POLICY_URL && (
            <>
              {" "}
              See{" "}
              <a
                href={PROVIDER_POLICY_URL}
                className="underline underline-offset-2"
                rel="noopener noreferrer"
                target="_blank"
              >
                {PROVIDER}&apos;s data policy
              </a>{" "}
              for details.
            </>
          )}
        </p>
      </Section>

      <Section title="Your map stays in your browser">
        <p>
          Your map and memo transcripts are saved in this browser&apos;s local
          storage so they survive a reload. They aren&apos;t synced anywhere.
          Clearing your browser data, or clicking <strong>New map</strong>,
          deletes them. Use <strong>Export → JSON</strong> to keep a copy and{" "}
          <strong>Import</strong> to restore it.
        </p>
      </Section>

      <Section title="Tips">
        <p>
          Avoid recording passwords, health or financial details, or other
          people&apos;s private information.
        </p>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-medium text-zinc-900 dark:text-zinc-100">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-6">{children}</div>
    </section>
  );
}
