import { handleStatus } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

/** The caller's own submissions, newest first. */
export const GET = (request: Request) => handleStatus(request, null);
