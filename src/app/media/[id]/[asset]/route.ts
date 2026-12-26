import { handleMedia } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; asset: string }> };

export async function GET(request: Request, { params }: Context) {
  const { id, asset } = await params;
  return handleMedia(request, id, asset);
}
