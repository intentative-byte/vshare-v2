import { notFound } from "next/navigation";
import { OriginalsAdmin } from "@/components/originals/originals-admin";
import { intakeOverview } from "@/modules/originals/server";
import { readViewer } from "@/modules/profiles";

export const metadata = { title: "Originals" };

/** Intake, release and withdrawal of our own media. The admin layout has already required staff. */
export default async function OriginalsAdminPage() {
  const [overview, viewer] = await Promise.all([intakeOverview(), readViewer()]);
  if (!overview) notFound();

  return (
    <>
      <h1 className="font-display text-xl font-bold text-white">VSHARES Originals</h1>
      <p className="mt-1 text-sm text-silver">
        Submissions arrive here, are checked, and wait in Editorial review. Nothing is released until an administrator
        approves that exact file.
      </p>
      <OriginalsAdmin overview={overview} isAdmin={viewer?.roles.includes("admin") ?? false} />
    </>
  );
}
