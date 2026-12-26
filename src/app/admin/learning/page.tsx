import { notFound } from "next/navigation";
import { LearningAdmin } from "@/components/learning/learning-admin";
import { isDraftingAvailable, listForReview } from "@/modules/learning/server";
import { readViewer } from "@/modules/profiles";

export const metadata = { title: "Learning" };

/** Age labels, explanations and quizzes. The admin layout has already required staff. */
export default async function LearningAdminPage() {
  const viewer = await readViewer();
  if (!viewer) notFound();
  const { cards, quizzes } = await listForReview(viewer.userId);

  return (
    <>
      <h1 className="font-display text-xl font-bold text-white">Learning</h1>
      <p className="mt-1 text-sm text-silver">
        Who each card suits, how it is explained at each level, and its quizzes. Whoever writes an explanation or a quiz
        cannot be the one to approve it.
      </p>
      <LearningAdmin cards={cards} quizzes={quizzes} canDraft={isDraftingAvailable()} />
    </>
  );
}
