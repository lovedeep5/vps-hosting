import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { USE_CLERK } from "@/api/client";

// Pages anyone can open. Everything else needs a signed-in user who has picked a team.
const isPublic = createRouteMatcher(["/", "/apps(.*)", "/login(.*)", "/signup(.*)", "/forgot-password(.*)", "/sso-callback(.*)", "/api/health"]);
const isAuthForm = createRouteMatcher(["/login(.*)", "/signup(.*)"]);
const isOnboarding = createRouteMatcher(["/onboarding(.*)"]);
const isStaff = createRouteMatcher(["/admin(.*)"]);

type Claims = { metadata?: { staff?: boolean } };

const withClerk = clerkMiddleware(
  async (auth, req) => {
    if (isAuthForm(req) && !req.nextUrl.searchParams.has("__clerk_ticket")) {
      // already signed in: skip the form (the dashboard guard below sends a team-less user to /onboarding)
      const s = await auth({ treatPendingAsSignedOut: false });
      if (s.userId) return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    if (isPublic(req)) return;
    // pending = signed in but has not chosen a team yet (Clerk's choose-organization task)
    const a = await auth({ treatPendingAsSignedOut: false });
    if (!a.userId) return a.redirectToSignIn({ returnBackUrl: req.url });
    if (a.sessionStatus === "pending" && !isOnboarding(req)) return NextResponse.redirect(new URL("/onboarding", req.url));
    if (isStaff(req) && (a.sessionClaims as Claims | null)?.metadata?.staff !== true) return NextResponse.redirect(new URL("/dashboard", req.url));
  },
  { signInUrl: "/login", signUpUrl: "/signup" },
);

// Mock auth (no Clerk key, or NEXT_PUBLIC_AUTH=mock): every page is open, as before.
export default USE_CLERK ? withClerk : () => NextResponse.next();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
