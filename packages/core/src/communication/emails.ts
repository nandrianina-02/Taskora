import { formatUsd, type Locale } from "@taskora/shared";

type Params = Record<string, string | number>;
interface Copy {
  subject: string;
  body: string[];
  action?: string;
}
type Template = (params: Params, locale: Locale) => { fr: Copy; en: Copy };

const usd = (params: Params, key: string, locale: Locale) => formatUsd(String(params[key] ?? "0"), locale);
const text = (params: Params, key: string) => String(params[key] ?? "");

/** Chaque message dit ce qui s'est passé, puis ce qu'il y a à faire, s'il y a quelque chose à faire. */
export const EMAIL_TEMPLATES = {
  VERIFY_EMAIL: (p) => ({
    fr: { subject: "Confirmez votre adresse e-mail", body: [`Bonjour ${text(p, "name")},`, "Confirmez votre adresse pour accéder aux missions. Ce lien est valable 24 heures."], action: "Confirmer mon adresse" },
    en: { subject: "Confirm your email address", body: [`Hello ${text(p, "name")},`, "Confirm your address to access missions. This link is valid for 24 hours."], action: "Confirm my address" },
  }),
  ACCOUNT_EXISTS: () => ({
    fr: { subject: "Vous avez déjà un compte Taskora", body: ["Quelqu'un a tenté de créer un compte avec cette adresse, qui est déjà inscrite.", "Si c'était vous, connectez-vous ou réinitialisez votre mot de passe. Sinon, ignorez ce message : rien n'a changé."], action: "Me connecter" },
    en: { subject: "You already have a Taskora account", body: ["Someone tried to create an account with this address, which is already registered.", "If it was you, sign in or reset your password. Otherwise ignore this message: nothing has changed."], action: "Sign in" },
  }),
  RESET_PASSWORD: () => ({
    fr: { subject: "Réinitialisez votre mot de passe", body: ["Une réinitialisation a été demandée pour votre compte. Ce lien est valable une heure et ne sert qu'une fois.", "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message."], action: "Choisir un nouveau mot de passe" },
    en: { subject: "Reset your password", body: ["A reset was requested for your account. This link is valid for one hour and works only once.", "If you did not request it, ignore this message."], action: "Choose a new password" },
  }),
  REAUTH_CODE: (p) => ({
    fr: { subject: `${text(p, "code")} : votre code de confirmation Taskora`, body: [`Votre code de confirmation est ${text(p, "code")}. Il est valable dix minutes et ne sert qu'une fois.`, "Il confirme une action sensible sur votre compte : moyen de retrait, mot de passe, double authentification, adresse ou suppression. Si vous n'êtes pas à l'origine de cette demande, changez la sécurité de votre compte Google et contactez-nous."], action: "" },
    en: { subject: `${text(p, "code")}: your Taskora confirmation code`, body: [`Your confirmation code is ${text(p, "code")}. It is valid for ten minutes and works only once.`, "It confirms a sensitive action on your account: payout method, password, two-step verification, address or deletion. If you did not request it, secure your Google account and contact us."], action: "" },
  }),
  PASSWORD_CODE: (p) => ({
    fr: { subject: `${text(p, "code")} : votre code pour changer de mot de passe`, body: [`Votre code est ${text(p, "code")}. Il est valable dix minutes et ne sert qu'une fois.`, "Il a été demandé depuis les paramètres de votre compte Taskora pour changer de mot de passe. Si vous n'êtes pas à l'origine de cette demande, ne communiquez ce code à personne et changez votre mot de passe."], action: "" },
    en: { subject: `${text(p, "code")}: your code to change your password`, body: [`Your code is ${text(p, "code")}. It is valid for ten minutes and works only once.`, "It was requested from your Taskora account settings to change your password. If you did not request it, share this code with no one and change your password."], action: "" },
  }),
  CHANGE_EMAIL: () => ({
    fr: { subject: "Confirmez votre nouvelle adresse e-mail", body: ["Confirmez cette adresse pour qu'elle remplace l'ancienne sur votre compte Taskora. Ce lien est valable 24 heures."], action: "Confirmer cette adresse" },
    en: { subject: "Confirm your new email address", body: ["Confirm this address so it replaces the previous one on your Taskora account. This link is valid for 24 hours."], action: "Confirm this address" },
  }),
  WELCOME: (p) => ({
    fr: { subject: "Votre compte Taskora est prêt", body: [`Bonjour ${text(p, "name")},`, "Votre adresse est confirmée. Les missions ouvertes dans votre pays vous attendent.", "Un conseil : lisez les conditions d'une mission avant de la commencer. Une étape manquée est la première cause de refus."], action: "Voir les missions" },
    en: { subject: "Your Taskora account is ready", body: [`Hello ${text(p, "name")},`, "Your address is confirmed. Missions open in your country are waiting for you.", "One tip: read a mission's requirements before you start. A missed step is the main cause of rejection."], action: "See missions" },
  }),
  REWARD_AVAILABLE: (p, l) => ({
    fr: { subject: `${usd(p, "amount", l)} disponibles dans votre portefeuille`, body: [`Votre récompense pour « ${text(p, "title")} » est validée : ${usd(p, "amount", l)} sont disponibles.`], action: "Voir mon portefeuille" },
    en: { subject: `${usd(p, "amount", l)} available in your wallet`, body: [`Your reward for "${text(p, "title")}" is validated: ${usd(p, "amount", l)} is available.`], action: "See my wallet" },
  }),
  REWARD_REVERSED: (p, l) => ({
    fr: { subject: "Une récompense a été annulée", body: [`La récompense de ${usd(p, "amount", l)} pour « ${text(p, "title")} » a été annulée.`, p.reason ? `Motif : ${text(p, "reason")}` : "Le partenaire n'a pas confirmé cette mission.", "Si vous pensez qu'il s'agit d'une erreur, vous pouvez la contester depuis votre historique."], action: "Voir le détail" },
    en: { subject: "A reward was reversed", body: [`The ${usd(p, "amount", l)} reward for "${text(p, "title")}" was reversed.`, p.reason ? `Reason: ${text(p, "reason")}` : "The partner did not confirm this mission.", "If you think this is a mistake, you can dispute it from your history."], action: "See details" },
  }),
  BONUS_CREDITED: (p, l) => ({
    fr: { subject: "Un bonus a été crédité", body: [`${usd(p, "amount", l)} ont été ajoutés à votre solde disponible.`], action: "Voir mon portefeuille" },
    en: { subject: "A bonus was credited", body: [`${usd(p, "amount", l)} was added to your available balance.`], action: "See my wallet" },
  }),
  ADJUSTMENT_APPLIED: (p, l) => ({
    fr: { subject: "Votre solde a été corrigé", body: [`Une correction de ${usd(p, "amount", l)} a été appliquée à votre solde.`, `Motif : ${text(p, "reason")}`], action: "Voir l'opération" },
    en: { subject: "Your balance was corrected", body: [`A ${usd(p, "amount", l)} correction was applied to your balance.`, `Reason: ${text(p, "reason")}`], action: "See the operation" },
  }),
  SUBMISSION_REJECTED: (p) => ({
    fr: { subject: "Votre travail n'a pas été accepté", body: [`Votre réponse à « ${text(p, "title")} » a été refusée.`, `Motif : ${text(p, "reason")}`, "Vous pouvez contester cette décision depuis votre historique."], action: "Voir le détail" },
    en: { subject: "Your work was not accepted", body: [`Your answer to "${text(p, "title")}" was rejected.`, `Reason: ${text(p, "reason")}`, "You can dispute this decision from your history."], action: "See details" },
  }),
  DISPUTE_RESOLVED: (p) => ({
    fr: { subject: "Votre contestation a été traitée", body: [text(p, "outcome") === "ACCEPTED" ? "Votre contestation a été acceptée." : "Votre contestation a été examinée et n'a pas été retenue.", text(p, "resolution")], action: "Voir le détail" },
    en: { subject: "Your dispute was reviewed", body: [text(p, "outcome") === "ACCEPTED" ? "Your dispute was accepted." : "Your dispute was reviewed and not upheld.", text(p, "resolution")], action: "See details" },
  }),
  WITHDRAWAL_REQUESTED: (p, l) => ({
    fr: { subject: `Retrait de ${usd(p, "amount", l)} demandé`, body: [`Nous avons reçu votre demande ${text(p, "reference")} vers ${text(p, "destination")}.`, "La somme est réservée jusqu'au paiement.", "Si vous n'êtes pas à l'origine de cette demande, changez votre mot de passe et écrivez-nous immédiatement."], action: "Suivre mon retrait" },
    en: { subject: `Withdrawal of ${usd(p, "amount", l)} requested`, body: [`We received your request ${text(p, "reference")} to ${text(p, "destination")}.`, "The amount is reserved until it is paid.", "If you did not make this request, change your password and contact us immediately."], action: "Track my withdrawal" },
  }),
  WITHDRAWAL_PAID: (p) => ({
    fr: { subject: `Votre retrait ${text(p, "reference")} est payé`, body: [`${text(p, "payout")} ont été envoyés vers ${text(p, "destination")}.`], action: "Voir le retrait" },
    en: { subject: `Your withdrawal ${text(p, "reference")} is paid`, body: [`${text(p, "payout")} was sent to ${text(p, "destination")}.`], action: "See the withdrawal" },
  }),
  WITHDRAWAL_FAILED: (p, l) => ({
    fr: { subject: `Votre retrait ${text(p, "reference")} n'a pas abouti`, body: [`Le paiement n'a pas pu être effectué. ${usd(p, "amount", l)} sont revenus sur votre solde disponible.`, "Vérifiez les coordonnées de votre moyen de retrait avant de recommencer."], action: "Voir le retrait" },
    en: { subject: `Your withdrawal ${text(p, "reference")} did not go through`, body: [`The payment could not be made. ${usd(p, "amount", l)} is back in your available balance.`, "Check your payout method details before trying again."], action: "See the withdrawal" },
  }),
  WITHDRAWAL_REJECTED: (p, l) => ({
    fr: { subject: `Votre retrait ${text(p, "reference")} a été refusé`, body: [`${usd(p, "amount", l)} sont revenus sur votre solde disponible.`, `Motif : ${text(p, "reason")}`, "Vous pouvez contester cette décision."], action: "Voir le retrait" },
    en: { subject: `Your withdrawal ${text(p, "reference")} was declined`, body: [`${usd(p, "amount", l)} is back in your available balance.`, `Reason: ${text(p, "reason")}`, "You can dispute this decision."], action: "See the withdrawal" },
  }),
  VERIFICATION_REQUIRED: () => ({
    fr: { subject: "Une vérification de votre compte est nécessaire", body: ["Une activité inhabituelle nous conduit à vérifier votre compte. Vos gains sont conservés.", "Les retraits reprendront une fois la vérification terminée."], action: "Voir ce qui est demandé" },
    en: { subject: "Your account needs to be verified", body: ["Unusual activity requires us to check your account. Your earnings are kept.", "Withdrawals will resume once the check is complete."], action: "See what is needed" },
  }),
  VERIFICATION_DECIDED: (p) => ({
    fr: { subject: "Votre vérification a été traitée", body: [text(p, "status") === "APPROVED" ? "Votre vérification est acceptée." : "Votre vérification n'a pas pu être acceptée.", text(p, "reason")], action: "Voir mon compte" },
    en: { subject: "Your verification was processed", body: [text(p, "status") === "APPROVED" ? "Your verification is approved." : "Your verification could not be approved.", text(p, "reason")], action: "See my account" },
  }),
  SECURITY_NEW_LOGIN: (p) => ({
    fr: { subject: "Connexion depuis un nouvel appareil", body: [`Votre compte vient d'être ouvert depuis ${text(p, "device")}${p.country ? `, ${text(p, "country")}` : ""}.`, "Si c'était vous, il n'y a rien à faire. Sinon, déconnectez cet appareil et changez votre mot de passe."], action: "Vérifier mes appareils" },
    en: { subject: "Sign-in from a new device", body: [`Your account was just opened from ${text(p, "device")}${p.country ? `, ${text(p, "country")}` : ""}.`, "If it was you, there is nothing to do. Otherwise, sign out that device and change your password."], action: "Check my devices" },
  }),
  SECURITY_PASSWORD_CHANGED: () => ({
    fr: { subject: "Votre mot de passe a été modifié", body: ["Le mot de passe de votre compte vient de changer. Les autres appareils ont été déconnectés et les retraits sont suspendus quelques heures par précaution.", "Si ce n'était pas vous, écrivez-nous immédiatement."], action: "Contacter le support" },
    en: { subject: "Your password was changed", body: ["Your account password was just changed. Other devices were signed out and withdrawals are paused for a few hours as a precaution.", "If it was not you, contact us immediately."], action: "Contact support" },
  }),
  SECURITY_METHOD_ADDED: (p) => ({
    fr: { subject: "Un moyen de retrait a été ajouté", body: [`${text(p, "destination")} a été ajouté à votre compte. Il sera utilisable dans ${text(p, "hours")} heures.`, "Si ce n'était pas vous, supprimez-le et changez votre mot de passe."], action: "Voir mes moyens de retrait" },
    en: { subject: "A payout method was added", body: [`${text(p, "destination")} was added to your account. It can be used in ${text(p, "hours")} hours.`, "If it was not you, remove it and change your password."], action: "See my payout methods" },
  }),
  ACCOUNT_STATUS: (p) => ({
    fr: { subject: "L'état de votre compte a changé", body: [({ ACTIVE: "Votre compte est de nouveau actif.", LIMITED: "Certaines missions sont temporairement limitées sur votre compte.", SUSPENDED: "Votre compte est suspendu.", BANNED: "Votre compte est fermé à la suite d'une fraude confirmée." } as Record<string, string>)[text(p, "status")] ?? "", p.reason ? `Motif : ${text(p, "reason")}` : "", text(p, "status") === "ACTIVE" ? "" : "Vous pouvez contester cette décision en répondant à ce message ou depuis la page Contact."], action: "Ouvrir Taskora" },
    en: { subject: "Your account status has changed", body: [({ ACTIVE: "Your account is active again.", LIMITED: "Some missions are temporarily limited on your account.", SUSPENDED: "Your account is suspended.", BANNED: "Your account is closed following confirmed fraud." } as Record<string, string>)[text(p, "status")] ?? "", p.reason ? `Reason: ${text(p, "reason")}` : "", text(p, "status") === "ACTIVE" ? "" : "You can dispute this decision by replying to this message or from the Contact page."], action: "Open Taskora" },
  }),
  SUPPORT_REPLY: (p) => ({
    fr: { subject: `Réponse à votre demande ${text(p, "reference")}`, body: ["L'équipe vous a répondu :", text(p, "excerpt")], action: "Lire la réponse" },
    en: { subject: `Reply to your request ${text(p, "reference")}`, body: ["The team replied:", text(p, "excerpt")], action: "Read the reply" },
  }),
  DELETION_CANCELLED: () => ({
    fr: { subject: "La suppression de votre compte est annulée", body: ["Vous vous êtes reconnecté : la suppression programmée de votre compte est annulée et vos gains sont conservés.", "Si ce n'était pas vous, changez votre mot de passe et écrivez-nous."], action: "Vérifier mes appareils" },
    en: { subject: "Your account deletion is cancelled", body: ["You signed in again: the scheduled deletion of your account is cancelled and your earnings are kept.", "If it was not you, change your password and contact us."], action: "Check my devices" },
  }),
  DATA_EXPORT_READY: () => ({
    fr: { subject: "Vos données sont prêtes", body: ["La copie de vos données personnelles peut être téléchargée depuis vos paramètres pendant sept jours."], action: "Télécharger" },
    en: { subject: "Your data is ready", body: ["The copy of your personal data can be downloaded from your settings for seven days."], action: "Download" },
  }),
  DELETION_SCHEDULED: (p) => ({
    fr: { subject: "Suppression de votre compte programmée", body: [`Votre compte sera supprimé le ${text(p, "date")}. Connectez-vous avant cette date pour l'annuler.`, "Retirez votre solde avant cette échéance : il ne pourra plus être versé ensuite."], action: "Annuler la suppression" },
    en: { subject: "Your account is scheduled for deletion", body: [`Your account will be deleted on ${text(p, "date")}. Sign in before then to cancel.`, "Withdraw your balance before that date: it cannot be paid afterwards."], action: "Cancel deletion" },
  }),
  CONTACT_RECEIVED: () => ({
    fr: { subject: "Nous avons reçu votre message", body: ["Merci de nous avoir écrit. Nous répondons en général sous deux jours ouvrés."] },
    en: { subject: "We received your message", body: ["Thank you for writing to us. We usually reply within two working days."] },
  }),
  TEAM_ALERT: (p) => ({
    fr: { subject: `[Alerte] ${text(p, "title")}`, body: [text(p, "detail")], action: "Ouvrir l'administration" },
    en: { subject: `[Alert] ${text(p, "title")}`, body: [text(p, "detail")], action: "Open the back office" },
  }),
} satisfies Record<string, Template>;

export type EmailTemplate = keyof typeof EMAIL_TEMPLATES;

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

const DEFAULT_LINKS: Partial<Record<EmailTemplate, string>> = { TEAM_ALERT: "/admin", WELCOME: "/app/missions", ACCOUNT_EXISTS: "/login" };

export function renderEmail(webUrl: string, template: EmailTemplate, locale: Locale, params: Params, link?: string): { subject: string; html: string; text: string } {
  const copy = (EMAIL_TEMPLATES[template] as Template)(params, locale)[locale];
  const body = copy.body.filter(Boolean);
  const path = link ?? DEFAULT_LINKS[template] ?? "";
  const href = `${webUrl}/${locale}${path}`;
  const footer =
    locale === "fr"
      ? "Vous recevez ce message parce que vous avez un compte Taskora. Réglez vos notifications dans vos paramètres. Taskora ne demande jamais votre mot de passe par e-mail."
      : "You receive this message because you have a Taskora account. Adjust notifications in your settings. Taskora never asks for your password by email.";

  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;background:#f4f6fa;color:#101a33;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dfe4ee">
<tr><td style="padding:24px 32px;border-bottom:1px solid #dfe4ee;font-size:19px;font-weight:700;color:#0b1733">Taskora</td></tr>
<tr><td style="padding:28px 32px">
<h1 style="margin:0 0 18px;font-size:21px;line-height:1.35;color:#0b1733">${escapeHtml(copy.subject)}</h1>
${body.map((line) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${escapeHtml(line)}</p>`).join("\n")}
${copy.action ? `<p style="margin:24px 0 6px"><a href="${escapeHtml(href)}" style="display:inline-block;background:#1f5eff;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 20px;border-radius:6px">${escapeHtml(copy.action)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:18px 32px;border-top:1px solid #dfe4ee;font-size:12px;line-height:1.5;color:#5b6682">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const plain = [copy.subject, "", ...body, ...(copy.action ? ["", `${copy.action} : ${href}`] : []), "", footer].join("\n");
  return { subject: copy.subject, html, text: plain };
}
