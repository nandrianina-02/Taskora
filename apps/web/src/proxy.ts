import createMiddleware from "next-intl/middleware";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/**
 * Premier filtre de l'espace privé : sans cookie de session, inutile de
 * servir la page, on envoie vers la connexion. La vraie vérification reste
 * celle de l'API, qui refuse toute requête sans session valide.
 */
export default function proxy(request: NextRequest) {
  const match = /^\/(fr|en)\/(app|admin)(\/|$)/.exec(request.nextUrl.pathname);
  if (match && !request.cookies.has("taskora_session")) {
    const login = new URL(`/${match[1]}/login`, request.url);
    login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  const response = intl(request);
  // Lien de parrainage (« ?ref=CODE ») : le code est retenu 30 jours, l'API le lit à l'inscription (CDC 13).
  const ref = request.nextUrl.searchParams.get("ref")?.trim().toUpperCase();
  if (ref && /^[A-Z0-9]{4,16}$/.test(ref)) {
    response.cookies.set("taskora_ref", ref, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30, secure: request.nextUrl.protocol === "https:" });
  }
  return response;
}

export const config = {
  // Ni l'API, ni les fichiers statiques, ni les fichiers techniques à la racine.
  matcher: ["/((?!api|_next|_vercel|sw\\.js|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|icon|apple-icon|opengraph-image|.*\\..*).*)"],
};
