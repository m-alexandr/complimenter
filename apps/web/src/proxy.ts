import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/** Must match `SESSION_COOKIE` in `apps/api/src/auth/session.service.ts`. */
const SESSION_COOKIE = 'cmpl_session';

/**
 * Routes reachable without a session:
 * - `/auth/*` — native shell hands over a one-time code here;
 * - `/unauthorized` — the destination of this redirect.
 */
const PUBLIC_PREFIXES = ['/auth/', '/unauthorized'];

/**
 * Optimistic gate. The cookie is HttpOnly and we cannot validate it here (that
 * is the API's job), so this only checks that a session token exists at all: it
 * keeps the app's HTML from being served to a visitor with no cookie, while the
 * client-side `AppShell` gate handles expired/invalid tokens via `/api/me`.
 * Server-side redirects also mean no flash of protected markup on first paint.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) return NextResponse.next();

  if (request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = '/unauthorized';
  // Remember the page the visitor wanted (query included) so login can resume it.
  url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // Everything except Next internals, the favicon and static assets.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
};
