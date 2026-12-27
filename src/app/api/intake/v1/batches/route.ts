import { handleOpenBatch } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

/** Opens a batch of submissions. docs/VSHARES_ORIGINALS_INTAKE.md */
export const POST = (request: Request) => handleOpenBatch(request);
