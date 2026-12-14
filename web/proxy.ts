import { NextResponse, type NextRequest } from "next/server";

// Cheap routing by cookie presence only. Every API call still checks the workspace for real,
// and app pages send you to /onboarding if the cookie turns out to be stale.
export function proxy(req: NextRequest) {
  if (req.cookies.has("bodi_auth")) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/onboarding";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/dashboard/:path*", "/lockin/:path*", "/account/:path*", "/planner/:path*", "/progress/:path*", "/devices/:path*"] };
