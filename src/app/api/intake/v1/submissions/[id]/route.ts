import { handleStatus } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return handleStatus(request, (await params).id);
}
