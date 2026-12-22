import { Controller, Delete, Get, HttpCode, Inject, Post, Query, Req, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { auth, devices, DomainError, type Context, type Origin } from "@taskora/core";
import type { User } from "@taskora/database";
import { asLocale } from "@taskora/shared";
import { changePasswordSchema, emailOnlySchema, googleCompleteSchema, loginSchema, mfaChallengeSchema, mfaEnableSchema, pageQuery, passwordCodeSchema, reauthSchema, registerSchema, resetPasswordSchema, tokenSchema, z } from "@taskora/validation";
import { CONTEXT, CurrentSession, DuringMaintenance, Filters, From, Id, Input, Me, Public } from "../http/decorators.js";
import { clearSessionCookie, REFERRAL_COOKIE, sessionBody, setSessionCookie, type ApiRequest, type Session } from "../http/request.js";

const OAUTH_COOKIE = "taskora_oauth";

@ApiTags("Authentification")
@Controller("auth")
export class AuthController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  private signIn(request: ApiRequest, response: Response, session: auth.SessionResult) {
    setSessionCookie(this.ctx.config, response, session);
    return { status: "signed_in" as const, ...sessionBody(request, session) };
  }

  @Public()
  @Post("register")
  @HttpCode(202)
  @ApiOperation({ summary: "Créer un compte (CDC 4.1)", description: "Réponse identique que l'adresse soit libre ou déjà inscrite." })
  async register(@Input(registerSchema) body: z.output<typeof registerSchema>, @From() origin: Origin, @Req() request: ApiRequest) {
    const referral = body.referralCode ?? (request.cookies as Record<string, string>)[REFERRAL_COOKIE]?.toUpperCase().slice(0, 16);
    await auth.register(this.ctx, { ...body, referralCode: referral || undefined }, origin);
    return { status: "pending_verification" };
  }

  @Public()
  @Post("resend-verification")
  @HttpCode(202)
  async resend(@Input(emailOnlySchema) body: z.output<typeof emailOnlySchema>, @From() origin: Origin) {
    await auth.resendVerification(this.ctx, body.email, origin);
    return { status: "sent_if_needed" };
  }

  @Public()
  @Post("verify-email")
  @HttpCode(200)
  async verifyEmail(@Input(tokenSchema) body: z.output<typeof tokenSchema>, @From() origin: Origin, @Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    try {
      return this.signIn(request, response, await auth.verifyEmail(this.ctx, body.token, origin));
    } catch (error) {
      // Compte protégé par la double authentification : l'adresse est confirmée, la connexion reste à faire.
      if (error instanceof DomainError && error.code === "LOGIN_REQUIRED") return { status: "login_required" as const };
      throw error;
    }
  }

  @Public()
  @DuringMaintenance()
  @Post("login")
  @HttpCode(200)
  async login(@Input(loginSchema) body: z.output<typeof loginSchema>, @From() origin: Origin, @Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    const result = await auth.login(this.ctx, body, origin);
    if (result.kind === "mfa") return { status: "mfa_required" as const, challenge: result.challenge };
    return this.signIn(request, response, result.session);
  }

  @Public()
  @DuringMaintenance()
  @Post("mfa")
  @HttpCode(200)
  @ApiOperation({ summary: "Second facteur après le mot de passe" })
  async mfa(@Input(mfaChallengeSchema) body: z.output<typeof mfaChallengeSchema>, @From() origin: Origin, @Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    return this.signIn(request, response, await auth.completeMfa(this.ctx, body, origin));
  }

  /** Publique : on doit pouvoir effacer un cookie dont la session a déjà expiré. */
  @Public()
  @DuringMaintenance()
  @Post("logout")
  @HttpCode(204)
  async logout(@CurrentSession() session: Session | null, @Res({ passthrough: true }) response: Response): Promise<void> {
    if (session) await auth.revokeSessions(this.ctx, session.user.id, { only: session.id, reason: "LOGOUT" });
    clearSessionCookie(this.ctx.config, response);
  }

  @Public()
  @DuringMaintenance()
  @Get("session")
  @ApiOperation({ summary: "État de la session courante, sans erreur si personne n'est connecté" })
  session(@CurrentSession() session: Session | null) {
    if (!session) return { authenticated: false };
    return {
      authenticated: true,
      userId: session.user.id,
      status: session.user.status,
      locale: session.user.locale,
      roles: session.roles,
      permissions: [...session.permissions],
      mfa: session.mfa,
      mfaEnabled: Boolean(session.user.mfaEnabledAt),
      // Même règle que la garde : l'interface l'annonce d'emblée, quel que soit
      // l'écran auquel le rôle a droit (CDC 4.5).
      mfaRequired: this.ctx.config.isStrict && session.roles.some((role) => role !== "USER") && !session.mfa,
    };
  }

  @Public()
  @Post("forgot-password")
  @HttpCode(202)
  async forgot(@Input(emailOnlySchema) body: z.output<typeof emailOnlySchema>, @From() origin: Origin) {
    await auth.forgotPassword(this.ctx, body, origin);
    return { status: "sent_if_exists" };
  }

  @Public()
  @Post("reset-password")
  @HttpCode(200)
  async reset(@Input(resetPasswordSchema) body: z.output<typeof resetPasswordSchema>, @From() origin: Origin, @Res({ passthrough: true }) response: Response) {
    await auth.resetPassword(this.ctx, body, origin);
    clearSessionCookie(this.ctx.config, response);
    return { status: "password_reset" };
  }

  // --- Google ----------------------------------------------------------------

  @Public()
  @Get("google")
  @ApiOperation({ summary: "Redirige vers Google (si configuré)" })
  async google(@Query("locale") locale: string | undefined, @Res() response: Response): Promise<void> {
    const { url, state } = await auth.googleStart(this.ctx, asLocale(locale ?? "fr"));
    // Le cookie lie le retour de Google au navigateur qui l'a demandé.
    response.cookie(OAUTH_COOKIE, state, { httpOnly: true, secure: this.ctx.config.cookieSecure, sameSite: "lax", path: "/api/v1/auth/google", maxAge: 600_000 });
    response.redirect(302, url);
  }

  @Public()
  @Get("google/callback")
  async googleCallback(@Query("code") code: string | undefined, @Query("state") state: string | undefined, @From() origin: Origin, @Req() request: ApiRequest, @Res() response: Response): Promise<void> {
    const web = this.ctx.config.WEB_URL;
    const bound = (request.cookies as Record<string, string>)[OAUTH_COOKIE];
    response.clearCookie(OAUTH_COOKIE, { path: "/api/v1/auth/google" });
    try {
      if (!code || !state || !bound || bound !== state) throw new DomainError("OAUTH_STATE", "Session de connexion expirée", 400);
      const outcome = await auth.googleCallback(this.ctx, { code, state }, origin);
      const base = `${web}/${outcome.locale}/auth/google`;
      if (outcome.kind === "signup") return response.redirect(302, `${base}?status=signup&ticket=${encodeURIComponent(outcome.ticket)}`);
      if (outcome.result.kind === "mfa") return response.redirect(302, `${base}?status=mfa&challenge=${encodeURIComponent(outcome.result.challenge)}`);
      setSessionCookie(this.ctx.config, response, outcome.result.session);
      return response.redirect(302, `${base}?status=signed_in`);
    } catch (error) {
      const reason = error instanceof DomainError ? error.code : "OAUTH_FAILED";
      if (!(error instanceof DomainError)) this.ctx.logger.warn({ err: error }, "Retour Google en échec");
      return response.redirect(302, `${web}/fr/auth/google?status=error&code=${encodeURIComponent(reason)}`);
    }
  }

  @Public()
  @Post("google/complete")
  @HttpCode(200)
  @ApiOperation({ summary: "Termine une inscription par Google : pays et date de naissance" })
  async googleComplete(@Input(googleCompleteSchema) body: z.output<typeof googleCompleteSchema>, @From() origin: Origin, @Req() request: ApiRequest, @Res({ passthrough: true }) response: Response) {
    return this.signIn(request, response, await auth.googleComplete(this.ctx, body, origin));
  }

  // --- Sécurité du compte ----------------------------------------------------

  @ApiCookieAuth()
  @Post("password")
  @HttpCode(204)
  async changePassword(@Me() user: User, @CurrentSession() session: Session, @Input(changePasswordSchema) body: z.output<typeof changePasswordSchema>, @From() origin: Origin): Promise<void> {
    await auth.changePassword(this.ctx, user, session.id, body, origin);
  }

  @ApiCookieAuth()
  @Post("password/code")
  @HttpCode(204)
  @ApiOperation({ summary: "Envoie à l'adresse du compte un code pour changer de mot de passe" })
  async passwordCode(@Me() user: User): Promise<void> {
    await auth.sendPasswordCode(this.ctx, user);
  }

  @ApiCookieAuth()
  @Post("password/verify")
  @HttpCode(204)
  @ApiOperation({ summary: "Vérifie ce code ; la session peut alors enregistrer un nouveau mot de passe pendant dix minutes" })
  async passwordVerify(@Me() user: User, @CurrentSession() session: Session, @Input(passwordCodeSchema) body: z.output<typeof passwordCodeSchema>): Promise<void> {
    await auth.verifyPasswordCode(this.ctx, user, session.id, body.code);
  }

  @ApiCookieAuth()
  @Post("mfa/setup")
  @ApiOperation({ summary: "Prépare la double authentification : secret et adresse otpauth" })
  mfaSetup(@Me() user: User) {
    return auth.beginMfa(this.ctx, user);
  }

  @ApiCookieAuth()
  @Post("mfa/enable")
  @ApiOperation({ summary: "Active la double authentification : code de l'application, plus mot de passe ou code e-mail" })
  mfaEnable(@Me() user: User, @CurrentSession() session: Session, @Input(mfaEnableSchema) body: z.output<typeof mfaEnableSchema>, @From() origin: Origin) {
    return auth.enableMfa(this.ctx, user, session.id, body.code, origin, { password: body.password, emailCode: body.emailCode });
  }

  @ApiCookieAuth()
  @Post("reauth-code")
  @HttpCode(204)
  @ApiOperation({ summary: "Envoie un code de confirmation par e-mail, pour un compte sans mot de passe ni double authentification" })
  async reauthCode(@Me() user: User): Promise<void> {
    await auth.sendReauthCode(this.ctx, user);
  }

  @ApiCookieAuth()
  @Post("mfa/disable")
  @HttpCode(204)
  async mfaDisable(@Me() user: User, @Input(reauthSchema) body: z.output<typeof reauthSchema>, @From() origin: Origin): Promise<void> {
    await auth.disableMfa(this.ctx, user, body, origin);
  }

  @ApiCookieAuth()
  @Get("sessions")
  sessions(@Me() user: User, @CurrentSession() session: Session) {
    return devices.listSessions(this.ctx, user.id, session.id);
  }

  @ApiCookieAuth()
  @Post("sessions/revoke-others")
  revokeOthers(@Me() user: User, @CurrentSession() session: Session, @From() origin: Origin) {
    return devices.revokeOtherSessions(this.ctx, user.id, session.id, origin);
  }

  @ApiCookieAuth()
  @Delete("sessions/:id")
  @HttpCode(204)
  async revoke(@Me() user: User, @Id() id: string, @From() origin: Origin): Promise<void> {
    await devices.revokeSession(this.ctx, user.id, id, origin);
  }

  @ApiCookieAuth()
  @Get("devices")
  devices(@Me() user: User) {
    return devices.listDevices(this.ctx, user.id);
  }

  @ApiCookieAuth()
  @Post("devices/:id/block")
  @HttpCode(204)
  async block(@Me() user: User, @CurrentSession() session: Session, @Id() id: string, @From() origin: Origin): Promise<void> {
    await devices.blockDevice(this.ctx, user.id, id, session.id, origin);
  }

  @ApiCookieAuth()
  @Post("devices/:id/unblock")
  @HttpCode(204)
  async unblock(@Me() user: User, @Id() id: string, @From() origin: Origin): Promise<void> {
    await devices.unblockDevice(this.ctx, user.id, id, origin);
  }

  @ApiCookieAuth()
  @Get("security-log")
  securityLog(@Me() user: User, @Filters(pageQuery) query: z.output<typeof pageQuery>) {
    return devices.securityLog(this.ctx, user.id, query);
  }
}
