import { handleTick } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

/** Called by the scheduler once a minute. 404 without the shared secret. */
export const POST = (request: Request) => handleTick(request);
