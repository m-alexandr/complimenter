import { LoginScreen } from '@/components/login-screen';

/**
 * Server-side destination for `proxy.ts` when no session cookie is present.
 * Kept as a separate route so the redirect target is stable and cacheable,
 * and so the login screen can be linked to directly.
 */
export default async function UnauthorizedPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return <LoginScreen next={next} />;
}
