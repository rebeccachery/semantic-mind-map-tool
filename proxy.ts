import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, getAccessConfig, verifySessionToken } from "@/lib/access";

/**
 * Invite-code gate for pages and API routes. AI routes check access again
 * themselves (lib/guard.ts), so this is the friendly front door, not the
 * only lock.
 */

/** Reachable without an invite code. */
const PUBLIC_PATHS = new Set(["/access", "/demo", "/privacy", "/api/access"]);

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const access = getAccessConfig();
  if (access.state === "off") return NextResponse.next();

  const isApi = pathname.startsWith("/api/");
  if (access.state === "misconfigured") {
    console.error(JSON.stringify({ route: "proxy", status: 503, reason: access.reason }));
    return isApi
      ? NextResponse.json(
          { error: "The app isn't set up for visitors yet.", code: "access_misconfigured" },
          { status: 503 }
        )
      : new NextResponse("This app isn't set up for visitors yet.", { status: 503 });
  }

  const session = await verifySessionToken(request.cookies.get(ACCESS_COOKIE)?.value, access);
  if (session) return NextResponse.next();

  if (isApi) {
    return NextResponse.json(
      { error: "Please enter your invite code to continue.", code: "access_required" },
      { status: 401 }
    );
  }
  const url = request.nextUrl.clone();
  url.pathname = "/access";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next's static assets and files with an extension
  // (icons, images), so the gate never blocks CSS or JS.
  matcher: ["/((?!_next/static|_next/image|.*\\.[a-zA-Z0-9]+$).*)"],
};
