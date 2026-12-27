"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import {
  approveRelease,
  cancelRelease,
  createProducer,
  issueCredential,
  retrySubmission,
  revokeCredential,
  setReleaseControls,
  withdrawOriginal,
  type IntakeOverview,
  type OriginalForStaff,
} from "@/modules/originals";

const blockerText: Record<string, string> = {
  emergency_stop: "The emergency stop is on.",
  no_media_for_this_revision: "The words changed after the file was submitted. Submit a new revision.",
  media_revoked: "Access to this file was revoked. Submit a new revision.",
  rights_not_confirmed: "Rights are not confirmed.",
  source_link_not_checked: "The source links have not been checked.",
  needs_independent_approval: "It still needs approval from people who did not make it.",
  open_objection: "A reviewer has an open objection to this revision.",
  ledger_broken: "The decision ledger does not validate. Stop and investigate.",
};

type Outcome = { ok: true; data: unknown } | { ok: false; error: { message: string } };

const when = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6 rounded-[var(--radius-card)] border border-border bg-surface p-5">
      <h2 className="font-display text-lg font-bold text-white">{title}</h2>
      {children}
    </section>
  );
}

export function OriginalsAdmin({ overview, isAdmin }: { overview: IntakeOverview; isAdmin: boolean }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);

  function act(done: string, action: () => Promise<Outcome>, onData?: (data: unknown) => void) {
    setMessage(null);
    startTransition(async () => {
      const result = await action().catch((): Outcome => ({
        ok: false,
        error: { message: "Could not reach the server, so nothing changed." },
      }));
      setMessage({ ok: result.ok, text: result.ok ? done : result.error.message });
      if (result.ok) {
        onData?.(result.data);
        router.refresh();
      }
    });
  }

  const { controls } = overview;
  const change = (patch: Partial<typeof controls>, done: string) =>
    act(done, () => setReleaseControls({ ...controls, ...patch }));

  function addProducer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    act("Producer saved.", () =>
      createProducer({
        slug: String(form.get("slug")),
        displayName: String(form.get("displayName")),
        linkToMe: form.get("linkToMe") === "on",
      }),
    );
  }

  return (
    <>
      <p role="status" className={message ? `mt-4 text-sm ${message.ok ? "text-success" : "text-danger"}` : "sr-only"}>
        {message?.text}
      </p>

      <Panel title="Switches">
        <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          {(
            [
              ["Intake", controls.intakeEnabled, "intakeEnabled"],
              ["Publisher", controls.publisherEnabled, "publisherEnabled"],
              ["Emergency stop", controls.emergencyStop, "emergencyStop"],
            ] as const
          ).map(([name, on, key]) => (
            <li key={key}>
              <p className="text-silver-dim">{name}</p>
              <p className="font-semibold text-white">{on ? "On" : "Off"}</p>
              {isAdmin ? (
                <Button
                  variant={key === "emergencyStop" && !on ? "danger" : "secondary"}
                  className="mt-2"
                  disabled={busy}
                  onClick={() => change({ [key]: !on }, `${name} is now ${on ? "off" : "on"}.`)}
                >
                  Turn {name.toLowerCase()} {on ? "off" : "on"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-silver-dim">
          The emergency stop halts intake and release, and stops the public playing any original, at once.
        </p>
      </Panel>

      <Panel title="Cards">
        {overview.originals.length === 0 ? <p className="mt-2 text-sm text-silver">No accepted originals yet.</p> : null}
        <ul className="mt-3 grid gap-4">
          {overview.originals.map((item) => (
            <OriginalRow key={item.contentId} item={item} isAdmin={isAdmin} busy={busy} act={act} />
          ))}
        </ul>
      </Panel>

      <Panel title="Submissions">
        {overview.submissions.length === 0 ? <p className="mt-2 text-sm text-silver">Nothing submitted yet.</p> : null}
        <ul className="mt-3 grid gap-3">
          {overview.submissions.map((s) => (
            <li key={s.id} className="rounded-[var(--radius-control)] border border-border p-3 text-sm">
              <p className="text-white">
                {s.contentId}, revision {s.revision}: <strong>{s.state.replace("_", " ")}</strong>
              </p>
              <p className="text-xs text-silver-dim">{when(s.createdAt)}</p>
              {s.lastError ? <p className="mt-1 text-danger">{s.lastError}</p> : null}
              {s.report ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-silver">
                    {s.report.failed.length} failed, {s.report.checks.filter((c) => c.status === "attention").length} to look at
                  </summary>
                  <ul className="mt-2 grid gap-1 text-xs text-silver">
                    {s.report.checks.map((check) => (
                      <li key={check.id}>
                        <strong className={check.status === "fail" ? "text-danger" : check.status === "pass" ? "text-success" : "text-gold"}>
                          {check.status === "fail" ? "Failed" : check.status === "pass" ? "Passed" : "Look at"}
                        </strong>{" "}
                        {check.id}: {check.detail}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {s.state === "quarantined" || s.state === "failed" ? (
                <Button
                  variant="secondary"
                  className="mt-2"
                  disabled={busy}
                  onClick={() => act("Queued to be checked again.", () => retrySubmission({ submissionId: s.id }))}
                >
                  Check again
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>

      {isAdmin ? (
        <Panel title="Producers">
          {token ? (
            <div className="mt-3 rounded-[var(--radius-control)] border border-gold/30 bg-raised p-3 text-sm">
              <p className="text-white">Copy this credential now. It is not shown again.</p>
              <code className="mt-1 block break-all text-gold">{token}</code>
              <Button variant="ghost" onClick={() => setToken(null)}>
                Hide it
              </Button>
            </div>
          ) : null}
          <ul className="mt-3 grid gap-3">
            {overview.producers.map((producer) => (
              <li key={producer.id} className="rounded-[var(--radius-control)] border border-border p-3 text-sm">
                <p className="text-white">
                  {producer.displayName} ({producer.slug}){producer.linked ? ", linked to a person" : ""}
                </p>
                <ul className="mt-2 grid gap-1 text-xs text-silver">
                  {overview.credentials
                    .filter((c) => c.producerId === producer.id)
                    .map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-3">
                        {c.label}: {c.revokedAt ? "revoked" : `expires ${when(c.expiresAt)}`}
                        {c.revokedAt ? null : (
                          <Button
                            variant="danger"
                            disabled={busy}
                            onClick={() => act("Credential revoked.", () => revokeCredential({ credentialId: c.id }))}
                          >
                            Revoke {c.label}
                          </Button>
                        )}
                      </li>
                    ))}
                </ul>
                <Button
                  variant="secondary"
                  className="mt-2"
                  disabled={busy}
                  onClick={() =>
                    act(
                      "Credential created.",
                      () => issueCredential({ producerId: producer.id, label: `${producer.slug} service`, days: 30 }),
                      (data) => setToken(String(data)),
                    )
                  }
                >
                  Create a 30-day credential for {producer.slug}
                </Button>
              </li>
            ))}
          </ul>
          <form onSubmit={addProducer} className="mt-4 grid gap-3 sm:max-w-sm">
            <TextField id="producer-slug" name="slug" label="Producer id" hint="Lower case, for example: dot" required />
            <TextField id="producer-name" name="displayName" label="Name" required />
            <label className="flex min-h-11 items-center gap-2 text-sm text-text">
              <input type="checkbox" name="linkToMe" className="size-5" /> This producer is me
            </label>
            <Button type="submit" variant="secondary" disabled={busy}>
              Save producer
            </Button>
          </form>
        </Panel>
      ) : null}
    </>
  );
}

function OriginalRow({
  item,
  isAdmin,
  busy,
  act,
}: {
  item: OriginalForStaff;
  isAdmin: boolean;
  busy: boolean;
  act: (done: string, action: () => Promise<Outcome>) => void;
}) {
  const [reason, setReason] = useState("");
  const live = item.status === "published";
  const waiting = item.status === "draft" || item.status === "pending";

  return (
    <li className="rounded-[var(--radius-control)] border border-border p-3 text-sm">
      <p className="font-semibold text-white">
        {item.title}: {item.status}
      </p>
      <p className="text-xs break-all text-silver-dim">
        {item.slug} · file {item.sha256}
      </p>
      {waiting && item.blockers.length > 0 ? (
        <ul className="mt-2 list-disc pl-5 text-silver">
          {item.blockers.map((blocker) => (
            <li key={blocker}>{blockerText[blocker] ?? blocker}</li>
          ))}
        </ul>
      ) : null}
      {item.approval && waiting ? (
        <p className="mt-2 text-silver">
          Release approved until {when(item.approval.expiresAt)}. The publisher releases it on its next run.
          {item.approval.lastResult ? ` Last attempt: ${item.approval.lastResult}` : ""}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {isAdmin && waiting && !item.approval ? (
          <Button
            disabled={busy || item.blockers.length > 0}
            onClick={() =>
              act("Release approved for this exact file.", () =>
                approveRelease({ contentId: item.contentId, versionId: item.versionId, sha256: item.sha256 }),
              )
            }
          >
            Approve release of {item.title}
          </Button>
        ) : null}
        {isAdmin && waiting && item.approval ? (
          <Button variant="secondary" disabled={busy} onClick={() => act("Release cancelled.", () => cancelRelease({ contentId: item.contentId }))}>
            Cancel release
          </Button>
        ) : null}
      </div>
      {live || (item.status === "archived" && !item.revoked) ? (
        <div className="mt-3 grid gap-2 sm:max-w-md">
          <TextField
            id={`reason-${item.contentId}`}
            label="Reason for taking it down"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {live ? (
              <Button
                variant="secondary"
                disabled={busy || reason.trim().length < 3}
                onClick={() => act("Taken down.", () => withdrawOriginal({ contentId: item.contentId, reason, revokeMedia: false }))}
              >
                Take down
              </Button>
            ) : null}
            <Button
              variant="danger"
              disabled={busy || reason.trim().length < 3}
              onClick={() =>
                act("Taken down, and the file can no longer be played.", () =>
                  withdrawOriginal({ contentId: item.contentId, reason, revokeMedia: true }),
                )
              }
            >
              Take down and revoke the file
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
