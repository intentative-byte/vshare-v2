import { GrowthBoard } from "@/components/learning/growth-board";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { readEvidence } from "@/modules/learning/server";
import { readViewer } from "@/modules/profiles";
import { isDatabaseConfigured } from "@/platform/env";

export const metadata = { title: "Growth Board" };

export default async function GrowthPage() {
  const viewer = isDatabaseConfigured() ? await readViewer() : null;
  const registered = viewer !== null && !viewer.isGuest;
  const evidence = registered ? await readEvidence() : null;

  return (
    <>
      <PageHeader
        eyebrow="You"
        title="Growth Board"
        description="What you have shown you know, subject by subject. Only you can see this."
      />
      {!registered ? (
        <EmptyState
          title="Growth Boards need an account"
          body="Accounts are for people aged 18 or over. Anyone can practise every quiz without one, and nothing about them is kept."
          action={{ href: "/sign-in?next=%2Fyou%2Fgrowth", label: "Sign in" }}
        />
      ) : !evidence ? (
        <ErrorState title="Your board did not load" body="Nothing is lost. Try again in a moment.">
          <ButtonLink href="/you/growth">Try again</ButtonLink>
        </ErrorState>
      ) : evidence.subjects.length === 0 ? (
        <EmptyState
          title="No evidence yet"
          body="Take a quiz on any card and choose to keep the result. A subject appears here once there is something real to show."
          action={{ href: "/explore", label: "Find something to learn" }}
        />
      ) : (
        <GrowthBoard evidence={evidence} />
      )}
    </>
  );
}
