import { AccessFrame } from "./AccessFrame";
import { LoginForm } from "./login-form";
import { afterSignIn } from "./next";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string | string[];
    next?: string | string[];
  }>;
}) {
  const { error, next } = await searchParams;
  const linkExpired = error === "link";
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  return (
    <AccessFrame title="Sign in">
      <LoginForm
        configured={configured}
        linkExpired={linkExpired}
        next={afterSignIn(next)}
      />
    </AccessFrame>
  );
}
