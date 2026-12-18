import { Controller, Get, HttpCode, Inject, Patch, Post, Put, Res, UploadedFile } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { system, userAnalytics, users, type Context, type Origin } from "@taskora/core";
import type { User } from "@taskora/database";
import type { Locale } from "@taskora/shared";
import { changeCountrySchema, changeEmailSchema, notificationPreferencesSchema, periodQuery, phoneOtpSchema, reauthSchema, testimonialSchema, tokenSchema, updateProfileSchema, z } from "@taskora/validation";
import { CONTEXT, CurrentSession, Filters, From, Input, Lang, Me, Public } from "../http/decorators.js";
import { required, Uploaded, type Upload } from "../http/files.js";
import { clearSessionCookie, isStaff, type Session } from "../http/request.js";

@ApiTags("Utilisateurs")
@ApiCookieAuth()
@Controller("users")
export class UsersController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("me")
  @ApiOperation({ summary: "Profil et état du compte (CDC 4.3)" })
  me(@Me() user: User) {
    return users.accountView(this.ctx, user);
  }

  @Patch("me")
  async update(@Me() user: User, @Input(updateProfileSchema) body: z.output<typeof updateProfileSchema>) {
    await users.updateProfile(this.ctx, user, body);
    return users.accountView(this.ctx, await this.ctx.db.user.findUniqueOrThrow({ where: { id: user.id } }));
  }

  @Get("me/activity")
  @ApiOperation({ summary: "Activité récente (CDC 5.3)" })
  activity(@Me() user: User) {
    return userAnalytics.recentActivity(this.ctx, user.id, 20);
  }

  @Get("me/overview")
  @ApiOperation({ summary: "Tableau de bord : soldes, compteurs, missions recommandées (CDC 5.1)" })
  overview(@Me() user: User, @CurrentSession() session: Session, @Lang() locale: Locale) {
    return userAnalytics.userOverview(this.ctx, user, isStaff(session), locale);
  }

  @Get("me/stats")
  @ApiOperation({ summary: "Séries des graphiques, calculées depuis le registre (CDC 5.2)" })
  stats(@Me() user: User, @Filters(periodQuery) query: z.output<typeof periodQuery>) {
    return userAnalytics.userSeries(this.ctx, user, query);
  }

  @Get("me/preferences")
  preferences(@Me() user: User) {
    return users.readPreferences(this.ctx, user.id);
  }

  @Put("me/preferences")
  async savePreferences(@Me() user: User, @Input(notificationPreferencesSchema) body: z.output<typeof notificationPreferencesSchema>) {
    await users.savePreferences(this.ctx, user.id, body.preferences);
    return users.readPreferences(this.ctx, user.id);
  }

  @Post("me/email")
  @HttpCode(202)
  async changeEmail(@Me() user: User, @Input(changeEmailSchema) body: z.output<typeof changeEmailSchema>, @From() origin: Origin) {
    await users.requestEmailChange(this.ctx, user, body, origin);
    return { status: "confirmation_sent" };
  }

  @Public()
  @Post("confirm-email")
  @HttpCode(204)
  async confirmEmail(@Input(tokenSchema) body: z.output<typeof tokenSchema>, @From() origin: Origin): Promise<void> {
    await users.confirmEmailChange(this.ctx, body.token, origin);
  }

  @Post("me/phone/code")
  @HttpCode(202)
  async phoneCode(@Me() user: User) {
    await users.sendPhoneCode(this.ctx, user);
    return { status: "sent" };
  }

  @Post("me/phone/confirm")
  @HttpCode(204)
  async phoneConfirm(@Me() user: User, @Input(phoneOtpSchema) body: z.output<typeof phoneOtpSchema>, @From() origin: Origin): Promise<void> {
    await users.confirmPhone(this.ctx, user, body.code, origin);
  }

  @Post("me/identity")
  @ApiOperation({ summary: "Ouvre la vérification d'identité chez le prestataire (CDC 4.4)" })
  identity(@Me() user: User) {
    return users.startIdentityCheck(this.ctx, user);
  }

  @Post("me/country")
  @ApiOperation({ summary: "Demande de changement de pays, examinée par le support" })
  country(@Me() user: User, @Input(changeCountrySchema) body: z.output<typeof changeCountrySchema>) {
    return users.requestCountryChange(this.ctx, user, body);
  }

  @Post("me/avatar")
  @Uploaded("avatar")
  avatar(@Me() user: User, @UploadedFile() file: Upload | undefined) {
    return users.storeFile(this.ctx, user.id, "avatar", required(file));
  }

  @Get("me/data-requests")
  dataRequests(@Me() user: User) {
    return users.listDataRequests(this.ctx, user.id);
  }

  @Post("me/export")
  @HttpCode(202)
  @ApiOperation({ summary: "Export de toutes ses données (CDC 21.3)" })
  async exportData(@Me() user: User) {
    await users.requestExport(this.ctx, user.id);
    return { status: "queued" };
  }

  @Post("me/deletion")
  @ApiOperation({ summary: "Suppression du compte, effective après un délai de réflexion" })
  async deletion(@Me() user: User, @Input(reauthSchema) body: z.output<typeof reauthSchema>, @From() origin: Origin, @Res({ passthrough: true }) response: Response) {
    const result = await users.requestDeletion(this.ctx, user, body, origin);
    clearSessionCookie(this.ctx.config, response);
    return result;
  }

  @Post("me/testimonial")
  @HttpCode(202)
  @ApiOperation({ summary: "Témoignage, publié seulement après relecture (CDC 3.1)" })
  async testimonial(@Me() user: User, @Input(testimonialSchema) body: z.output<typeof testimonialSchema>) {
    await system.submitTestimonial(this.ctx, user.id, body);
    return { status: "pending_review" };
  }
}
