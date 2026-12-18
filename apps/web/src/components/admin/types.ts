/*
 * Types des réponses de l'administration, déduits des fonctions du cœur qui
 * les produisent : un champ renommé côté serveur casse la compilation ici, et
 * non l'écran en production. Imports de types uniquement : rien n'est embarqué
 * dans le navigateur.
 */
import type { adminUsers, disputes, lists, operations, partners, platformAnalytics, rates, support, system, treasury } from "@taskora/core";
import type { Out } from "@/lib/api-types";

type Item<T> = T extends { items: (infer U)[] } ? U : T extends (infer U)[] ? U : never;

export type AdminOverview = Out<typeof platformAnalytics.adminOverview>;
export type Queues = Out<typeof platformAnalytics.workQueues>;
export type PartnerReport = Out<typeof platformAnalytics.partnerReport>;
export type UserReport = Out<typeof platformAnalytics.userReport>;
export type MissionReport = Out<typeof platformAnalytics.missionReport>;
export type FinanceReport = Out<typeof platformAnalytics.financeReport>;

export type UserList = Out<typeof adminUsers.listUsers>;
export type UserRow = Item<UserList>;
export type UserFile = Out<typeof adminUsers.userFile>;
export type Roles = Out<typeof adminUsers.listRoles>;

export type Partners = Out<typeof lists.listPartners>;
export type PartnerFile = Out<typeof partners.partnerDetail>;
export type FieldSpec = PartnerFile["adapterInfo"]["credentials"][number];
export interface Adapter {
  key: string;
  name: string;
  documentationUrl?: string;
  capabilities: { catalog: boolean; personal: boolean; wall: boolean };
  credentials: FieldSpec[];
  settings: FieldSpec[];
}

export type Offers = Out<typeof operations.listAdminOffers>;
export type OfferRow = Item<Offers>;
export type Tasks = Out<typeof operations.listTasks>;
export type TaskRow = Item<Tasks>;
export type TaskFile = Out<typeof operations.readTask>;
export type Submissions = Out<typeof operations.listSubmissions>;
export type SubmissionRow = Item<Submissions>;
export type Conversions = Out<typeof operations.listAdminConversions>;
export type ConversionRow = Item<Conversions>;
export type ConversionFile = Out<typeof operations.conversionFile>;
export type Webhooks = Out<typeof system.listWebhooks>;
export type WebhookRow = Item<Webhooks>;
export type WebhookFile = Out<typeof system.webhookFile>;

export type Withdrawals = Out<typeof operations.listAdminWithdrawals>;
export type WithdrawalRow = Item<Withdrawals>;
export type WithdrawalFile = Out<typeof operations.withdrawalFile>;
export type Revealed = Out<typeof operations.revealDestination>;

export type Treasury = Out<typeof treasury.treasuryPosition>;
export type Settlements = Out<typeof lists.listSettlements>;
export type Adjustments = Out<typeof operations.listAdjustments>;
export type AdjustmentRow = Item<Adjustments>;
export type Ledger = Out<typeof operations.listLedger>;
export type LedgerRow = Item<Ledger>;
export type Rates = Out<typeof rates.latestRates>;
export type Rules = Out<typeof lists.listRules>;
export type Campaigns = Out<typeof lists.listCampaigns>;
export type Channels = Out<typeof lists.listChannels>;
export type ChannelRow = Item<Channels>;

export type Fraud = Out<typeof operations.listFraud>;
export type FraudRow = Item<Fraud>;
export type Blocks = Out<typeof lists.listBlocks>;

export type Tickets = Out<typeof support.staffTickets>;
export type TicketRow = Item<Tickets>;
export type TicketFile = Out<typeof support.staffTicket>;
export type Disputes = Out<typeof disputes.staffDisputes>;
export type DisputeRow = Item<Disputes>;
export type Contacts = Out<typeof lists.listContacts>;
export type ContactRow = Item<Contacts>;

export type PageVersions = Out<typeof lists.listPageVersions>;
export type FaqItems = Out<typeof lists.listFaqAdmin>;
export type Incidents = Out<typeof lists.listIncidents>;
export type Testimonials = Out<typeof lists.listTestimonials>;

export type SettingsView = Out<typeof system.settingsView>;
export type Setting = SettingsView["settings"][number];

export type Reports = Out<typeof lists.listReports>;
export type Audit = Out<typeof system.listAudit>;
export type AuditRow = Item<Audit>;
export type AccessLog = Out<typeof system.listAccessLog>;
export type AccessRow = Item<AccessLog>;
export type Jobs = Out<typeof lists.listJobs>;

/** Membre tel que le résument les listes : identité courte pour une cellule. */
export interface PersonLike {
  id: string;
  email: string;
  country?: string;
  profile?: { firstName: string; lastName?: string } | null;
}
