import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DESK_BROWSER_KEYS } from "@/lib/desk/persist-keys";
import { loadDeskKv, saveDeskKv } from "@/lib/worker/kv";

export const Route = createFileRoute("/backup")({ component: BackupPage });

function readBrowser(): Record<string, string> {
  const browser: Record<string, string> = {};
  for (const key of DESK_BROWSER_KEYS) {
    const value = localStorage.getItem(key);
    if (value != null) browser[key] = value;
  }
  return browser;
}

function BackupPage() {
  const [note, setNote] = useState("Download this phone’s Desk history before the preview goes away.");

  const download = async () => {
    const server = await loadDeskKv().catch(() => ({}));
    const browser = { ...server, ...readBrowser() };
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), browser }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "the-desk-browser-backup.json";
    link.click();
    URL.revokeObjectURL(url);
    setNote(`Saved ${Object.keys(browser).length} browser records.`);
  };

  const restore = async (file: File) => {
    const parsed = JSON.parse(await file.text()) as { browser?: Record<string, string> };
    const browser = parsed.browser ?? {};
    let count = 0;
    for (const key of DESK_BROWSER_KEYS) {
      const value = browser[key];
      if (value == null) continue;
      localStorage.setItem(key, value);
      await saveDeskKv({ data: { key, value } }).catch(() => undefined);
      count += 1;
    }
    setNote(`Restored ${count} browser records. Open the desk and confirm Performance and the paper books.`);
  };

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <p className="font-mono text-xs uppercase tracking-widest text-muted">The Desk backup</p>
      <h1 className="mt-2 text-2xl text-ink">Move picks, parlays, and settings</h1>
      <p className="mt-3 text-sm text-muted">
        Tickets on the server move with the database import. This page moves the history stored on this phone: paper
        books, locked calls, props, parlays, tennis grades, price watch, and the stake-cap bankroll.
      </p>
      <button type="button" className="mt-6 h-11 rounded-lg bg-ink px-4 text-sm text-bg" onClick={() => void download()}>
        Download backup
      </button>
      <label className="mt-4 block text-sm text-muted">
        Restore a backup file
        <input
          className="mt-2 block w-full text-sm"
          type="file"
          accept="application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void restore(file);
          }}
        />
      </label>
      <p className="mt-4 text-sm text-ink">{note}</p>
      <p className="mt-6 text-sm">
        <a className="underline" href="/">
          Back to the desk
        </a>
      </p>
    </main>
  );
}
