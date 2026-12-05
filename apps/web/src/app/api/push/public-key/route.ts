import { getVapidKeys } from "@/lib/push";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await getSession())) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json({ key: (await getVapidKeys()).publicKey });
}
