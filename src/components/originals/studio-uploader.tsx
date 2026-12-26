"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { openStudioSession, type BatchItemResult, type SubmissionStatus } from "@/modules/originals";

type Line = { contentId: string; state: string; detail: string[]; id?: string };
type Answer<T> = { ok: true; data: T } | { ok: false; error: { message: string } };

const stateText: Record<string, string> = {
  receiving: "Waiting for its files",
  queued: "Received. Waiting to be checked",
  checking: "Being checked",
  in_review: "Checked. Waiting for a reviewer",
  quarantined: "Not accepted. Fix these and raise the revision number",
  failed: "Could not be checked. Staff can try again",
  expired: "Ran out of time. Submit it again",
  refused: "Not accepted",
};

/**
 * Batch upload in the browser. It uses the same interface as every other
 * producer, with a one-hour credential held only in this page's memory.
 */
export function StudioUploader() {
  const input = useRef<HTMLInputElement>(null);
  const token = useRef<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function api<T>(method: string, path: string, body?: BodyInit): Promise<Answer<T>> {
    const response = await fetch(`/api/intake/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${token.current}` },
      body,
    });
    return (await response.json()) as Answer<T>;
  }

  const describe = (s: SubmissionStatus): Line => ({
    id: s.submissionId,
    contentId: s.contentId,
    state: s.state,
    detail: [
      ...(s.lastError ? [s.lastError] : []),
      ...(s.report?.checks.filter((c) => c.status === "fail").map((c) => c.detail) ?? []),
    ],
  });

  async function connect(): Promise<boolean> {
    const session = await openStudioSession({});
    if (!session.ok) {
      setProblem(session.error.message);
      return false;
    }
    token.current = session.data;
    return true;
  }

  async function submit() {
    const files = [...(input.current?.files ?? [])];
    const byName = new Map(files.map((file) => [file.name, file]));
    setProblem(null);
    const manifests: Array<{ files?: Record<string, { filename: string } | null> }> = [];
    for (const file of files.filter((f) => f.name.endsWith(".json"))) {
      try {
        manifests.push(JSON.parse(await file.text()));
      } catch {
        setProblem(`${file.name} is not valid JSON.`);
        return;
      }
    }
    if (manifests.length === 0) {
      setProblem("Choose at least one manifest (.json) and the files it names.");
      return;
    }
    const wanted = manifests.flatMap((m) => Object.values(m.files ?? {}).flatMap((f) => (f ? [f.filename] : [])));
    const missing = wanted.filter((name) => !byName.has(name));
    if (missing.length > 0) {
      setProblem(`These files are named in a manifest but were not chosen: ${missing.join(", ")}`);
      return;
    }

    setBusy(true);
    try {
      if (!(await connect())) return;
      const opened = await api<{ items: BatchItemResult[] }>(
        "POST",
        "batches",
        JSON.stringify({ idempotency_key: crypto.randomUUID(), items: manifests }),
      );
      if (!opened.ok) {
        setProblem(opened.error.message);
        return;
      }
      const results: Line[] = [];
      for (const [index, item] of opened.data.items.entries()) {
        if (item.state === "refused") {
          results.push({
            contentId: item.contentId ?? `Manifest ${index + 1}`,
            state: "refused",
            detail: [item.reason, ...Object.entries(item.fields ?? {}).map(([field, text]) => `${field}: ${text}`)],
          });
          setLines([...results]);
          continue;
        }
        let failed: string | null = null;
        for (const [role, file] of Object.entries(manifests[index]?.files ?? {})) {
          const source = file && byName.get(file.filename);
          if (!source || item.state !== "receiving") continue;
          setLines([...results, { ...describe(item), detail: [`Sending ${source.name}`] }]);
          const sent = await api("PUT", `submissions/${item.submissionId}/files/${role}`, source);
          if (!sent.ok) {
            failed = `${source.name}: ${sent.error.message}`;
            break;
          }
        }
        const done = failed ? null : await api<SubmissionStatus>("POST", `submissions/${item.submissionId}/complete`);
        results.push(
          done?.ok
            ? describe(done.data)
            : { ...describe(item), detail: [failed ?? (done && !done.ok ? done.error.message : "Something went wrong")] },
        );
        setLines([...results]);
      }
    } catch {
      setProblem("The connection dropped. Submitting the same files again is safe: finished files are not sent twice.");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setProblem(null);
    setBusy(true);
    try {
      if (!token.current && !(await connect())) return;
      const list = await api<{ submissions: SubmissionStatus[] }>("GET", "submissions");
      if (list.ok) setLines(list.data.submissions.map(describe));
      else {
        token.current = null;
        setProblem(list.error.message);
      }
    } catch {
      setProblem("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-8">
      <label htmlFor="studio-files" className="text-sm font-semibold text-text">
        Manifests and files
      </label>
      <p id="studio-hint" className="text-sm text-silver-dim">
        Choose everything at once, up to twenty pieces.
      </p>
      <input
        ref={input}
        id="studio-files"
        type="file"
        multiple
        accept=".json,.mp4,.vtt,.png,.jpg,.jpeg,.webp"
        aria-describedby="studio-hint"
        className="mt-2 block min-h-11 w-full rounded-[var(--radius-control)] border border-border-strong bg-raised p-2 text-text"
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy} onClick={submit}>
          {busy ? "Working" : "Submit for review"}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={refresh}>
          Show my submissions
        </Button>
      </div>
      <p role="alert" className="mt-3 text-sm text-danger">
        {problem}
      </p>
      <ul aria-live="polite" className="mt-4 grid gap-3">
        {lines.map((line, index) => (
          <li key={line.id ?? index} className="rounded-[var(--radius-control)] border border-border bg-surface p-3 text-sm">
            <p className="font-semibold break-words text-white">{line.contentId}</p>
            <p className="text-silver">{stateText[line.state] ?? line.state}</p>
            {line.detail.length > 0 ? (
              <ul className="mt-1 list-disc pl-5 text-silver">
                {line.detail.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
