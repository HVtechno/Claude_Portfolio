// Portfolio link for one application:  h2ganesh.com/?for=<slug>
// Remembers the slug in a cookie, so on THAT visitor's browser the portfolio's
// CV link (/cv) and the CV PDF (/api/cv/pdf) show the tailored version.
// Does nothing at all for any request without ?for= or the cookie, and only
// runs on these three paths. Visit /?for=none to clear it.
import { NextResponse, type NextRequest } from "next/server";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COOKIE = "cv_for";

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  if (pathname === "/") {
    const f = searchParams.get("for");
    if (!f) return NextResponse.next();
    const res = NextResponse.next();
    if (f === "none") res.cookies.delete(COOKIE);
    else if (SLUG.test(f) && f.length <= 80) res.cookies.set(COOKIE, f, { path: "/", maxAge: 60 * 60 * 24 * 30, sameSite: "lax", httpOnly: true });
    return res;
  }
  const slug = req.cookies.get(COOKIE)?.value;
  if (!slug || !SLUG.test(slug)) return NextResponse.next();
  if (pathname === "/cv") {
    const url = req.nextUrl.clone();
    url.pathname = `/cv/a/${slug}`;
    url.search = "?via=portfolio";
    return NextResponse.rewrite(url);
  }
  if (pathname === "/api/cv/pdf" && searchParams.get("draft") !== "1") {
    const url = req.nextUrl.clone();
    url.pathname = `/api/cv/a/${slug}/pdf`;
    url.search = "?doc=cv&via=portfolio";
    const headers = new Headers(req.headers);
    headers.set("x-cv-via", "portfolio");
    return NextResponse.rewrite(url, { request: { headers } });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/", "/cv", "/api/cv/pdf"] };
