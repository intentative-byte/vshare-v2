import { handleUpload } from "@/modules/originals/server";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; role: string }> };

/** The raw bytes of one file named in the manifest. */
export async function PUT(request: Request, { params }: Context) {
  const { id, role } = await params;
  return handleUpload(request, id, role);
}
