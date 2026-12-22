// Obtient le jeton d'actualisation Gmail (GMAIL_REFRESH_TOKEN) pour l'envoi des e-mails.
//
//   node scripts/gmail-token.mjs <client_id> <client_secret>
//
// Le client OAuth doit être de type « Application de bureau » : Google accepte alors
// un retour vers 127.0.0.1 sur un port libre, sans adresse à déclarer. Seule la
// permission d'envoyer est demandée (gmail.send) : Taskora ne peut pas lire la boîte.
// Le jeton s'affiche dans ce terminal seulement ; il se colle ensuite dans Railway.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const [clientId, clientSecret] = process.argv.slice(2);
if (!clientId || !clientSecret) {
  console.error("Usage : node scripts/gmail-token.mjs <client_id> <client_secret>");
  process.exit(1);
}

const state = randomBytes(16).toString("hex");
const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (url.pathname !== "/") return response.writeHead(404).end();
  const finish = (message, code = 0) => {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(message);
    server.close();
    process.exitCode = code;
  };
  if (url.searchParams.get("state") !== state) return finish("Réponse inattendue : relancez le script.", 1);
  const code = url.searchParams.get("code");
  if (!code) return finish(`Autorisation refusée (${url.searchParams.get("error") ?? "inconnue"}).`, 1);

  const reply = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const data = await reply.json();
  if (!data.refresh_token) {
    console.error("Google n'a pas renvoyé de jeton d'actualisation :", data.error_description ?? data.error ?? reply.status);
    return finish("Échec : voir le terminal.", 1);
  }
  console.log("\nGMAIL_REFRESH_TOKEN =", data.refresh_token);
  console.log("\nÀ coller dans Railway (services api et workers), avec GMAIL_CLIENT_ID et GMAIL_CLIENT_SECRET.");
  finish("C'est fait. Vous pouvez fermer cet onglet et revenir au terminal.");
});

let redirect = "";
server.listen(0, "127.0.0.1", () => {
  redirect = `http://127.0.0.1:${server.address().port}`;
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.send",
    // offline et consent : sans eux, Google ne renvoie pas de jeton d'actualisation la deuxième fois.
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  console.log("Ouvrez cette adresse si le navigateur ne s'ouvre pas tout seul :\n" + auth.href);
  // Pas « cmd /c start » : cmd couperait l'adresse à chaque « & ».
  const opener = process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", auth.href]] : [process.platform === "darwin" ? "open" : "xdg-open", [auth.href]];
  spawn(opener[0], opener[1], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
});
