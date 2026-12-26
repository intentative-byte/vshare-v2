import { handleComplete } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleComplete(request, (await params).id);
}
