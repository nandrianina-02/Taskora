/*
 * Types des réponses de l'API, déduits des fonctions du cœur qui les
 * produisent : renommer un champ côté serveur casse la compilation du site au
 * lieu de casser l'écran en production. Rien de ce fichier n'est embarqué
 * dans le navigateur (imports de types uniquement).
 */
import type {
  auth,
  catalog,
  devices,
  disputes,
  inbox,
  publicContent,
  referrals,
  support,
  system,
  userAnalytics,
  users,
  wallet,
  withdrawals,
} from "@taskora/core";

/** Ce que devient une valeur une fois passée par JSON.stringify côté API. */
export type Jsonify<T> = T extends bigint
  ? string
  : T extends Date
    ? string
    : T extends { toJSON(): infer R }
      ? R
      : T extends readonly (infer U)[]
        ? Jsonify<U>[]
        : T extends object
          ? { [K in keyof T]: Jsonify<T[K]> }
          : T;

export type Out<F extends (...args: never[]) => unknown> = Jsonify<Awaited<ReturnType<F>>>;

export interface SessionState {
  authenticated: boolean;
  userId?: string;
  status?: string;
  locale?: string;
  roles?: string[];
  permissions?: string[];
  mfa?: boolean;
  mfaEnabled?: boolean;
  /** Rôle de l'équipe sans double authentification là où elle est exigée. */
  mfaRequired?: boolean;
}

export type Account = Out<typeof users.accountView>;
export type Preferences = Out<typeof users.readPreferences>;
export type DataRequests = Out<typeof users.listDataRequests>;
export type Overview = Out<typeof userAnalytics.userOverview>;
export type Series = Out<typeof userAnalytics.userSeries>;
export type Activity = Out<typeof userAnalytics.recentActivity>;
export type OfferList = Out<typeof catalog.listOffers>;
export type OfferDetail = Out<typeof catalog.getOffer>;
export type OfferStart = Out<typeof catalog.startOffer>;
export type MissionHistory = Out<typeof catalog.missionHistory>;
export type PersonalOffers = Out<typeof catalog.listPersonalOffers>;
export type PersonalStart = Out<typeof catalog.startPersonalOffer>;
export type WalletSummary = Out<typeof wallet.walletSummary>;
export type Transactions = Out<typeof wallet.listTransactions>;
export type Transaction = Out<typeof wallet.readTransaction>;
export type Conversions = Out<typeof wallet.listConversions>;
export type Conversion = Out<typeof wallet.readConversion>;
export type Withdrawals = Out<typeof wallet.listWithdrawals>;
export type Withdrawal = Out<typeof wallet.readWithdrawal>;
export type Channels = Out<typeof withdrawals.channelsFor>;
export type Blockers = Out<typeof withdrawals.accountBlockers>;
export type Methods = Out<typeof withdrawals.listMethods>;
export type Quote = Out<typeof withdrawals.quoteWithdrawal>;
export type Notifications = Out<typeof inbox.listNotifications>;
export type Tickets = Out<typeof support.listTickets>;
export type Ticket = Out<typeof support.readTicket>;
export type Disputes = Out<typeof disputes.listDisputes>;
export type Referral = Out<typeof referrals.referralOverview>;
export type Sessions = Out<typeof devices.listSessions>;
export type Devices = Out<typeof devices.listDevices>;
export type SecurityLog = Out<typeof devices.securityLog>;
export type MfaSetup = Out<typeof auth.beginMfa>;
export type MfaEnabled = Out<typeof auth.enableMfa>;
export type PublicSettings = Out<typeof publicContent.publicSettings>;
export type PublicCountries = Out<typeof publicContent.publicCountries>;
export type PublicCategories = Out<typeof publicContent.publicCategories>;
export type PublicChannels = Out<typeof publicContent.publicChannels>;
export type PublicOffers = Out<typeof publicContent.publicOffers>;
export type PublicTestimonials = Out<typeof publicContent.publicTestimonials>;
export type Faq = Out<typeof system.faqList>;
export type LegalPage = Out<typeof system.publishedPage>;
export type StatusPage = Out<typeof system.statusPage>;

/** Liste paginée telle que la renvoient les routes de listes. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
}
