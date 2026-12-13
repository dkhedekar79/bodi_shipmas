import { NextResponse, type NextRequest } from "next/server";

// Cheap routing by cookie presence only. Every API call still checks the login for real,
// and the app pages send you to /login if the cookie turns out to be stale.
const APP = ["/dashboard", "/lockin", "/onboarding", "/account"];
const AUTH = ["/login", "/signup"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const signedIn = req.cookies.has("bodi_auth");
  if (!signedIn && APP.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (signedIn && AUTH.includes(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/dashboard/:path*", "/lockin/:path*", "/onboarding/:path*", "/account/:path*", "/login", "/signup"] };
