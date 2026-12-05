"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AppHeader } from "./app-header";
import { MobileNav } from "./mobile-nav";
import { Sidebar } from "./sidebar";
import { ProfileIdentityProvider } from "./profile-identity";
import { ApiError, getCurrentUserId } from "../../lib/api";
import { getOnboardingStatus, invalidateOnboardingStatus } from "../../lib/onboarding";

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [statusState, setStatusState] = useState<"checking" | "ready" | "error">("checking");
  const [statusError, setStatusError] = useState("");
  const [profileExists, setProfileExists] = useState(false);
  const [preferencesExist, setPreferencesExist] = useState(false);

  useEffect(() => {
    let active = true;
    const checkSession = async (force = false) => {
      const token = sessionStorage.getItem("access_token");
      if (!token) {
        setStatusState("checking");
        router.replace("/login");
        return;
      }
      setStatusState("checking");
      setStatusError("");
      try {
        await getCurrentUserId(token);
        if (force) invalidateOnboardingStatus(token);
        const status = await getOnboardingStatus(token);
        if (!active || sessionStorage.getItem("access_token") !== token) return;
        setProfileExists(status.profileExists);
        setPreferencesExist(status.preferencesExist);
        setStatusState("ready");
        if (!status.profileExists && !pathname.startsWith("/profile/setup")) {
          router.replace("/profile/setup");
        } else if (
          status.profileExists &&
          !status.preferencesExist &&
          !pathname.startsWith("/profile/preferences") &&
          !pathname.startsWith("/profile/setup")
        ) {
          router.replace("/profile/preferences");
        }
      } catch (error) {
        if (!active || sessionStorage.getItem("access_token") !== token) return;
        if (error instanceof ApiError && error.status === 401) {
          router.replace("/login");
          return;
        }
        setStatusError("We couldn’t verify your onboarding status. Check your connection and try again.");
        setStatusState("error");
      }
    };
    const onSessionChange = () => { void checkSession(true); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkSession();
    };
    void checkSession();
    window.addEventListener("auth-session-changed", onSessionChange);
    window.addEventListener("onboarding-status-changed", onSessionChange);
    window.addEventListener("pageshow", onSessionChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener("auth-session-changed", onSessionChange);
      window.removeEventListener("onboarding-status-changed", onSessionChange);
      window.removeEventListener("pageshow", onSessionChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [pathname, router]);

  const isProfileSetup = pathname.startsWith("/profile/setup");
  const isPreferences = pathname.startsWith("/profile/preferences");
  const blockedByOnboarding =
    (!profileExists && !isProfileSetup) ||
    (profileExists && !preferencesExist && !isPreferences && !isProfileSetup);

  if (statusState === "checking" || (statusState === "ready" && blockedByOnboarding)) {
    return <main className="grid min-h-screen place-items-center bg-[#faf8f8]" aria-label="Checking your session"><div className="h-8 w-8 animate-pulse rounded-full bg-[#e8d4ce"/></main>;
  }

  if (statusState === "error") {
    return (
      <main className="grid min-h-screen place-items-center bg-[#faf8f8] px-5">
        <section className="max-w-md rounded-2xl border border-[#eadfd9] bg-white p-7 text-center shadow-sm">
          <p role="alert" className="text-sm leading-6 text-[#6e5c56]">{statusError}</p>
          <button
            type="button"
            onClick={() => {
              invalidateOnboardingStatus(sessionStorage.getItem("access_token") ?? undefined);
              setStatusState("checking");
              window.dispatchEvent(new Event("onboarding-status-changed"));
            }}
            className="mt-5 min-h-11 rounded-xl bg-[#a9513d] px-5 text-sm font-semibold text-white hover:bg-[#923f30]"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf8f8] text-[#241713]">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:shadow-lg">Skip to content</a>
      <ProfileIdentityProvider>
        <Sidebar />
        <div className="min-h-screen md:pl-[272px]">
          <AppHeader />
          <main id="main-content" className="mx-auto w-full max-w-[1440px] px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-7 sm:px-8 md:px-10 md:pb-12 lg:px-14 lg:pt-9">
            {children}
          </main>
        </div>
        <MobileNav />
      </ProfileIdentityProvider>
    </div>
  );
}
