"use client";

import { Loader } from "@taskora/ui";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { SessionState } from "./api-types";
import { useApi } from "./hooks";

interface Session extends SessionState {
  can: (...permissions: string[]) => boolean;
  staff: boolean;
}

const SessionContext = createContext<Session | null>(null);

/**
 * Session de l'espace privé. Le proxy a déjà écarté les visiteurs sans cookie ;
 * ici on traite le cookie expiré ou révoqué en renvoyant vers la connexion.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const { data, error } = useApi<SessionState>("/auth/session");
  const signedOut = data?.authenticated === false || error?.status === 401;

  useEffect(() => {
    if (!signedOut) return;
    const next = window.location.pathname + window.location.search;
    window.location.replace(`/${locale}/login?next=${encodeURIComponent(next)}`);
  }, [signedOut, locale]);

  if (!data?.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader label={t("loading")} />
      </div>
    );
  }
  const permissions = new Set(data.permissions ?? []);
  const value: Session = {
    ...data,
    can: (...wanted) => wanted.every((permission) => permissions.has(permission)),
    staff: (data.roles ?? []).some((role) => role !== "USER"),
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession hors de SessionProvider");
  return session;
}
