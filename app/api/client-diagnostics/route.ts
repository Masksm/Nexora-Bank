import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clean(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[redacted-id]")
    .slice(0, maxLength);
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return NextResponse.json({ ok: false }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
  }

  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== "object") {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const diagnostic = {
    type: clean(payload.type, 40) || "unknown",
    name: clean(payload.name, 100),
    message: clean(payload.message, 1000),
    stack: clean(payload.stack, 5000),
    pathname: clean(payload.pathname, 200),
    digest: clean(payload.digest, 100),
    timestamp: new Date().toISOString(),
  };

  console.error("[NEXORA_CLIENT_DIAGNOSTIC]", JSON.stringify(diagnostic));
  return NextResponse.json({ ok: true }, { status: 202 });
}
