import { useEffect, useState } from "react";
import type { UptimeReport, WorkerWindow } from "@/lib/worker/uptime";

function WindowLine({ label, window }: { label: string; window: WorkerWindow }) {
  const rate = window.successRate == null ? "n/a" : `${window.successRate}%`;
  return (
    <p className="text-xs text-muted">
      {label}: last {window.lastRunAt ? new Date(window.lastRunAt).toISOString() : "never"} · {window.runs}/
      {window.expected} runs · {rate} ok · {window.failures} failed · {window.missed} missed
      {window.gaps.length ? ` · ${window.gaps.length} gap${window.gaps.length === 1 ? "" : "s"}` : ""}
    </p>
  );
}

export function WorkerUptime() {
  const [report, setReport] = useState<UptimeReport | null>(null);
  useEffect(() => {
    let stop = false;
    const read = () => {
      void fetch("/api/jobs/uptime")
        .then((response) => response.json())
        .then((row: UptimeReport) => {
          if (!stop) setReport(row);
        })
        .catch(() => {
          if (!stop) setReport(null);
        });
    };
    read();
    const timer = window.setInterval(read, 15000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);
  if (!report) return <p className="mt-2 font-mono text-[11px] text-muted">Worker uptime not loaded yet.</p>;
  return (
    <section className="mt-2 rounded-lg border border-line bg-surface px-3 py-2">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted">Worker uptime</p>
      <WindowLine label="Scan 24h" window={report.scan.h24} />
      <WindowLine label="Scan 7d" window={report.scan.d7} />
      <WindowLine label="Settlement 24h" window={report.settle.h24} />
      <WindowLine label="Settlement 7d" window={report.settle.d7} />
      <p className="mt-1 text-[11px] text-muted">
        Query <a className="underline" href="/api/jobs/uptime">/api/jobs/uptime</a>
      </p>
    </section>
  );
}
