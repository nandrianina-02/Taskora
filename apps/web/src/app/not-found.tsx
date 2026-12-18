import "./globals.css";

// Adresse hors de toute langue (ex. « /xyz » sans préfixe) : page minimale bilingue.
export default function GlobalNotFound() {
  return (
    <html lang="fr">
      <body className="flex min-h-screen items-center px-6">
        <main className="mx-auto w-full max-w-xl">
          <p className="text-sm text-muted">404</p>
          <h1 className="mt-2 text-3xl font-bold">Page introuvable — Page not found</h1>
          <p className="mt-6 flex gap-6 text-sm">
            <a className="text-accent underline underline-offset-4" href="/fr">Accueil</a>
            <a className="text-accent underline underline-offset-4" href="/en">Home</a>
          </p>
        </main>
      </body>
    </html>
  );
}
