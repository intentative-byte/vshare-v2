import { notFound } from "next/navigation";
import { BrandLockup } from "@/components/shell/brand";
import { StudioUploader } from "@/components/originals/studio-uploader";
import { myProducer } from "@/modules/originals/server";
import { isDatabaseConfigured } from "@/platform/env";

export const metadata = { title: "Studio", robots: { index: false } };

/** Where a producer hands in their own work. Not found for everyone else. */
export default async function StudioPage() {
  const producer = isDatabaseConfigured() ? await myProducer() : null;
  if (!producer) notFound();

  return (
    <div className="min-h-svh">
      <header className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
        <BrandLockup instanceId="studio" />
      </header>
      <main id="content" className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        <h1 className="text-3xl text-white">Studio</h1>
        <p className="mt-2 text-silver">
          Submit finished work as {producer.displayName}. Each piece needs its manifest and the files it names. Nothing
          here publishes: every piece is checked, then reviewed by a person.
        </p>
        <StudioUploader />
      </main>
    </div>
  );
}
