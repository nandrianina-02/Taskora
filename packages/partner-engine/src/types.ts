import type { CategoryCode, HttpClient } from "@taskora/shared";

/**
 * Contrat commun à tous les réseaux (CDC 7.1). Le reste de l'application ne
 * connaît que ces types : brancher un nouveau partenaire revient à écrire un
 * adaptateur, jamais à modifier le catalogue, les conversions ou le registre.
 */
export interface AdapterContext {
  credentials: Record<string, string>;
  settings: Record<string, string | number | boolean>;
  http: HttpClient;
  /** URL publique exacte déclarée chez le partenaire, sans paramètres. */
  webhookUrl: string;
}

/** Ce que voit un connecteur hors de toute requête : ses seuls réglages. */
export type AdapterSettings = Pick<AdapterContext, "settings">;

/**
 * Résultat d'un test de connexion. `verified: false` signale qu'aucun service du
 * partenaire n'a pu être interrogé (pas de catalogue, connecteur configurable) :
 * la configuration est complète, mais rien ne prouve qu'elle est juste.
 */
export interface ConnectionTest {
  ok: boolean;
  detail: string;
  verified?: boolean;
}

/** Champ économique d'une notification que la signature du partenaire ne couvre pas. */
export type UnsignedField = "transaction" | "amount";

export interface FieldSpec {
  key: string;
  labelFr: string;
  labelEn: string;
  secret: boolean;
  required: boolean;
  helpFr?: string;
  helpEn?: string;
}

export interface NormalizedGoal {
  id: string;
  name: string;
  payoutMicros: bigint;
  minutes?: number;
}

export interface NormalizedOffer {
  externalId: string;
  category: CategoryCode;
  title: string;
  description: string;
  requirements?: string;
  imageUrl?: string;
  payoutMicros: bigint;
  variable?: boolean;
  /** Codes ISO ; « * » quand le partenaire garantit une offre mondiale. */
  countries: string[];
  devices: ("android" | "ios" | "desktop")[];
  minutes?: number;
  goals?: NormalizedGoal[];
  launchUrl?: string;
  repeatable?: boolean;
  expiresAt?: Date;
}

export interface PartnerUserContext {
  userRef: string;
  ip?: string;
  userAgent?: string;
  country: string;
  locale: "fr" | "en";
}

export interface LaunchRequest extends PartnerUserContext {
  clickId: string;
  offer: { externalId: string; launchUrl: string | null; category: string };
}

export interface PostbackRequest {
  method: string;
  /** URL complète telle que reçue, encodage compris : certaines signatures la couvrent octet par octet. */
  rawUrl: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  rawBody: string;
  ip?: string;
}

export type EventOutcome = "APPROVED" | "PENDING" | "REJECTED" | "REVERSED" | "ADJUSTED";

export interface NormalizedEvent {
  /** Identifiant unique de l'évènement, base du contrôle de doublon. */
  eventId: string;
  externalId: string;
  /** Transaction visée par une annulation ou un ajustement. */
  originalExternalId?: string;
  userRef?: string;
  clickId?: string;
  offerExternalId?: string;
  offerName?: string;
  goalId?: string;
  goalName?: string;
  kind: "COMPLETE" | "GOAL" | "SCREENOUT" | "BONUS";
  outcome: EventOutcome;
  /** Revenu de Taskora. Négatif uniquement pour un ajustement. */
  grossMicros: bigint;
  occurredAt?: Date;
  ip?: string;
  country?: string;
}

export interface Verification {
  valid: boolean;
  reason?: string;
}

export interface Acknowledgement {
  status: number;
  body: string;
  contentType: string;
}

export type AckKind = "accepted" | "duplicate" | "invalid" | "error";

export interface PartnerAdapter {
  key: string;
  name: string;
  /**
   * « verified » : formules relues dans la documentation publique.
   * « contract » : documentation réservée aux éditeurs inscrits ; l'adaptateur
   * suit le format connu et doit être confronté au contrat avant activation.
   */
  documentation: "verified" | "contract" | "internal";
  documentationUrl?: string;
  capabilities: { catalog: boolean; personal: boolean; wall: boolean };
  credentials: FieldSpec[];
  settings: FieldSpec[];
  /** Adresse à coller dans le tableau de bord du partenaire. */
  callbackTemplate(webhookUrl: string, context: AdapterSettings): string;
  testConnection(context: AdapterContext): Promise<ConnectionTest>;
  /**
   * Champs que la signature ne protège pas. Une notification rejouée avec une
   * autre transaction ou un autre montant resterait valide : seule la liste
   * des adresses d'envoi l'arrête, elle devient donc obligatoire (CDC 7.5, 32).
   */
  unsignedFields?(context: AdapterSettings): readonly UnsignedField[];
  fetchOffers?(context: AdapterContext): Promise<NormalizedOffer[]>;
  fetchPersonalOffers?(context: AdapterContext, user: PartnerUserContext): Promise<NormalizedOffer[]>;
  /** Porte d'entrée du mur d'offres, présentée comme une mission du catalogue. */
  wallOffer?(context: AdapterContext): NormalizedOffer;
  launchUrl(context: AdapterContext, request: LaunchRequest): string;
  verify(context: AdapterContext, request: PostbackRequest): Verification;
  parse(context: AdapterContext, request: PostbackRequest): NormalizedEvent;
  acknowledge(kind: AckKind, context: AdapterSettings): Acknowledgement;
}

export class PostbackFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostbackFormatError";
  }
}
