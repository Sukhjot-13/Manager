import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authorize, errorResponse } from "@/lib/auth";
import {
  getLastDatabasePing,
  listDiscoveredDatabases,
  pingAllDatabases,
} from "@/lib/dbPing";
import { clientIp } from "@/lib/visitor";

const NO_STORE = { "Cache-Control": "no-store" };

const pingBodySchema = z
  .object({
    projectSlug: z.string().trim().min(1).max(60).optional(),
  })
  .optional();

export async function GET(request: NextRequest): Promise<Response> {
  try {
    await authorize(request, "databases.ping");
    const projectSlug = request.nextUrl.searchParams.get("projectSlug") ?? undefined;
    const [databases, lastRun] = await Promise.all([
      listDiscoveredDatabases(projectSlug),
      getLastDatabasePing(),
    ]);
    return NextResponse.json(
      { databases, lastRun },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const principal = await authorize(request, "databases.ping");

    let rawBody: unknown = undefined;
    const text = await request.text();
    if (text.trim() !== "") {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: "invalid_request" },
          { status: 400, headers: NO_STORE },
        );
      }
    }

    const parsed = pingBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "invalid_request" },
        { status: 400, headers: NO_STORE },
      );
    }

    const report = await pingAllDatabases({
      actor: principal.email,
      ip: clientIp(request.headers),
      projectSlug: parsed.data?.projectSlug,
    });

    return NextResponse.json({ report }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
