import { BlockList, isIP } from "node:net";

/**
 * Derrière un proxy ou sur une socket double pile, Node présente souvent une
 * adresse IPv4 sous sa forme IPv6 (::ffff:a.b.c.d). Les partenaires publient,
 * eux, leurs adresses en IPv4 : sans cette normalisation, une liste correcte
 * refuserait toutes leurs notifications.
 */
function normalize(ip: string): string {
  const trimmed = ip.trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  return mapped ? mapped[1] : trimmed;
}

/**
 * Les réseaux d'offres publient leurs serveurs d'envoi sous forme de plages
 * (CIDR) autant que d'adresses isolées ; les deux sont acceptés (CDC 7.5).
 * Une liste vide laisse passer tout appelant : la signature reste alors la
 * seule vérification.
 */
export function ipAllowed(allowed: readonly string[], ip: string | undefined): boolean {
  if (allowed.length === 0) return true;
  if (!ip) return false;
  const address = normalize(ip);
  const family = isIP(address);
  if (family === 0) return false;
  const list = new BlockList();
  for (const entry of allowed) {
    const [base = "", bits] = entry.trim().split("/");
    const kind = isIP(base);
    if (kind === 0) continue;
    const type = kind === 4 ? "ipv4" : "ipv6";
    if (bits === undefined) {
      list.addAddress(base, type);
      continue;
    }
    // Une entrée enregistrée avant la validation stricte ne doit pas faire
    // échouer toute la vérification : elle est simplement ignorée.
    const prefix = Number(bits);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > (kind === 4 ? 32 : 128)) continue;
    list.addSubnet(base, prefix, type);
  }
  return list.check(address, family === 4 ? "ipv4" : "ipv6");
}
