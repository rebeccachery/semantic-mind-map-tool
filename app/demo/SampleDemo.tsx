"use client";

import Link from "next/link";
import { useState } from "react";
import MindMap from "@/components/MindMap";
import { SAMPLE_EDGES, SAMPLE_MEMOS, SAMPLE_NODES } from "@/lib/sampleMap";

const REPO_URL = "https://github.com/rebeccachery/semantic-mind-map-tool";

/** Edits stay in memory: a visitor's own saved map is never read or changed. */
export default function SampleDemo() {
  const [resetKey, setResetKey] = useState(0);

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
      <header className="border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Semantic Audio Map
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Turns voice memos into an editable mind map. This is a prepared
              sample: drag the ideas, or double-click one to rename it.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => setResetKey((k) => k + 1)}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              Reset
            </button>
            <a
              href={REPO_URL}
              className="rounded-full border border-zinc-300 px-3 py-1.5 text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              View code
            </a>
            <Link
              href="/"
              prefetch={false}
              className="rounded-full bg-zinc-900 px-3 py-1.5 font-medium text-white transition hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            >
              Record your own (invite code)
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col lg:flex-row">
        <section
          aria-label="Voice memo transcripts"
          className="border-b border-zinc-200 bg-white p-6 lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
            {SAMPLE_MEMOS.map((memo, i) => (
              <div key={memo.id}>
                <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Voice memo {i + 1}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {memo.transcript}
                </p>
              </div>
            ))}
          </div>
        </section>
        <div className="h-[70vh] min-h-[420px] w-full lg:h-auto lg:flex-1">
          <MindMap
            resetKey={resetKey}
            initialNodes={SAMPLE_NODES}
            initialEdges={SAMPLE_EDGES}
            memos={SAMPLE_MEMOS}
          />
        </div>
      </main>
    </div>
  );
}
