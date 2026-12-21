/**
 * Catalogue des permissions (CDC 2.5). Le code ne teste jamais un rôle, il
 * teste une permission : un nouveau rôle se compose dans l'administration sans
 * toucher à l'application.
 */
export const PERMISSIONS = {
  "dashboard.read": "Consulter les statistiques générales",
  "users.read": "Consulter les utilisateurs",
  "users.manage": "Suspendre, réactiver et annoter un compte",
  "users.verify": "Décider d'une vérification de compte",
  "roles.manage": "Attribuer les rôles et composer les permissions",
  "partners.read": "Consulter les partenaires",
  "partners.manage": "Configurer et activer les partenaires",
  "partners.secrets": "Saisir les clés des partenaires",
  "offers.read": "Consulter les missions",
  "offers.manage": "Activer, désactiver et modifier les missions",
  "tasks.manage": "Créer les micro-tâches internes",
  "submissions.review": "Examiner les soumissions et les justificatifs",
  "conversions.read": "Consulter les conversions et les récompenses",
  "conversions.manage": "Valider, refuser ou annuler une conversion",
  "disputes.read": "Consulter les contestations",
  "disputes.manage": "Trancher une contestation",
  "wallets.read": "Consulter les portefeuilles et le registre",
  "adjustments.request": "Proposer un ajustement de solde",
  "adjustments.approve": "Approuver un ajustement proposé par un autre",
  "withdrawals.read": "Consulter les demandes de retrait",
  "withdrawals.review": "Approuver ou rejeter un retrait",
  "withdrawals.pay": "Transmettre ou constater un paiement",
  "finance.read": "Consulter les finances et la réconciliation",
  "finance.manage": "Enregistrer un versement ou un mouvement de trésorerie",
  "fraud.read": "Consulter les alertes antifraude",
  "fraud.manage": "Traiter les alertes et gérer les blocages",
  "support.read": "Consulter les demandes d'assistance",
  "support.reply": "Répondre aux demandes d'assistance",
  "content.manage": "Modifier la FAQ, les pages et les incidents",
  "growth.manage": "Gérer les campagnes et le parrainage",
  "settings.read": "Consulter les paramètres",
  "settings.manage": "Modifier les paramètres généraux",
  "settings.financial": "Modifier les paramètres financiers",
  "reports.read": "Consulter et exporter les rapports",
  "audit.read": "Consulter les journaux d'activité",
  "system.manage": "Relancer les tâches et les évènements",
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const PERMISSION_CODES = Object.keys(PERMISSIONS) as Permission[];

/** Exigent une seconde authentification active sur le compte (CDC 4.5). */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = [
  "roles.manage",
  "partners.secrets",
  "conversions.manage",
  "adjustments.request",
  "adjustments.approve",
  "withdrawals.review",
  "withdrawals.pay",
  "finance.manage",
  "settings.financial",
];

export const ROLE_CODES = ["USER", "SUPPORT", "FINANCE", "ADMIN"] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export const DEFAULT_ROLES: Record<RoleCode, { nameFr: string; nameEn: string; description: string; permissions: Permission[] }> = {
  USER: {
    nameFr: "Utilisateur",
    nameEn: "User",
    description: "Accès à son seul espace personnel.",
    permissions: [],
  },
  SUPPORT: {
    nameFr: "Modérateur / Support",
    nameEn: "Moderator / Support",
    description: "Répond aux demandes et examine les justificatifs, sans toucher à l'argent (CDC 2.4).",
    permissions: [
      "users.read",
      "offers.read",
      "conversions.read",
      "disputes.read",
      "submissions.review",
      "withdrawals.read",
      "support.read",
      "support.reply",
    ],
  },
  FINANCE: {
    nameFr: "Finance",
    nameEn: "Finance",
    description: "Traite les retraits et la réconciliation. Ajouté au cahier des charges pour séparer les tâches.",
    permissions: [
      "dashboard.read",
      "users.read",
      "partners.read",
      "conversions.read",
      "wallets.read",
      "adjustments.request",
      "withdrawals.read",
      "withdrawals.review",
      "withdrawals.pay",
      "finance.read",
      "finance.manage",
      "fraud.read",
      "reports.read",
    ],
  },
  ADMIN: {
    nameFr: "Administrateur",
    nameEn: "Administrator",
    description: "Toutes les permissions.",
    permissions: PERMISSION_CODES,
  },
};
