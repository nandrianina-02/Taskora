/**
 * Formats de destination de paiement. Une faute de frappe envoie l'argent à un
 * inconnu : on contrôle donc le préfixe de l'opérateur, pas seulement la
 * longueur du numéro.
 */
export const DESTINATION_TYPES = ["PHONE_MVOLA", "PHONE_ORANGE", "PHONE_AIRTEL", "EMAIL_PAYPAL", "TRON", "EVM", "BITCOIN"] as const;
export type DestinationType = (typeof DESTINATION_TYPES)[number];

const MG_PREFIXES: Partial<Record<DestinationType, readonly string[]>> = {
  PHONE_MVOLA: ["34", "38"],
  PHONE_ORANGE: ["32", "37"],
  PHONE_AIRTEL: ["33"],
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TRON = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const EVM = /^0x[0-9a-fA-F]{40}$/;
const BITCOIN = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;

/** Renvoie la forme canonique, ou null si la saisie n'est pas recevable. */
export function normalizeDestination(type: string, input: string): string | null {
  const value = input.trim();
  const prefixes = MG_PREFIXES[type as DestinationType];
  if (prefixes) {
    const digits = value.replace(/[\s.()-]/g, "").replace(/^\+/, "");
    const local = digits.startsWith("261") ? digits.slice(3) : digits.replace(/^0/, "");
    if (!/^\d{9}$/.test(local)) return null;
    return prefixes.includes(local.slice(0, 2)) ? `+261${local}` : null;
  }
  switch (type) {
    case "EMAIL_PAYPAL":
      return EMAIL.test(value) && value.length <= 254 ? value.toLowerCase() : null;
    case "TRON":
      return TRON.test(value) ? value : null;
    case "EVM":
      return EVM.test(value) ? value : null;
    case "BITCOIN":
      return BITCOIN.test(value) ? value : null;
    default:
      return null;
  }
}

/** Forme affichable : assez pour reconnaître son compte, pas pour l'exploiter. */
export function maskDestination(type: string, value: string): string {
  if (type.startsWith("PHONE_")) {
    const local = `0${value.slice(4)}`;
    return `${local.slice(0, 3)} •• ••• ${local.slice(-2)}`;
  }
  if (type === "EMAIL_PAYPAL") {
    const [name = "", domain = ""] = value.split("@");
    return `${name.slice(0, 2)}${"•".repeat(Math.max(name.length - 2, 2))}@${domain}`;
  }
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}
