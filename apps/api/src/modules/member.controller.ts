import { Controller, Delete, Get, HttpCode, Inject, Patch, Post, Res, UploadedFile } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { disputes, inbox, referrals, support, users, type Context } from "@taskora/core";
import type { User } from "@taskora/database";
import { disputeSchema, notificationsQuery, pageQuery, pushRemoveSchema, pushSubscriptionSchema, ticketMessageSchema, ticketSchema, z } from "@taskora/validation";
import { CONTEXT, CurrentSession, Filters, Id, Input, Me } from "../http/decorators.js";
import { download, required, Uploaded, type Upload } from "../http/files.js";
import type { Session } from "../http/request.js";

@ApiTags("Notifications")
@ApiCookieAuth()
@Controller("notifications")
export class NotificationsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @ApiOperation({ summary: "Notifications internes (CDC 14.1)" })
  list(@Me() user: User, @Filters(notificationsQuery) query: z.output<typeof notificationsQuery>) {
    return inbox.listNotifications(this.ctx, user.id, query);
  }

  @Get("unread-count")
  async unread(@Me() user: User) {
    return { unread: await inbox.unreadCount(this.ctx, user.id) };
  }

  @Post("read-all")
  markAll(@Me() user: User) {
    return inbox.markAllRead(this.ctx, user.id);
  }

  @Post("push")
  @HttpCode(204)
  @ApiOperation({ summary: "Abonne ce navigateur aux notifications push (CDC 14.3)" })
  async subscribe(@Me() user: User, @Input(pushSubscriptionSchema) body: z.output<typeof pushSubscriptionSchema>): Promise<void> {
    await inbox.savePushSubscription(this.ctx, user.id, body);
  }

  @Delete("push")
  @HttpCode(204)
  async unsubscribe(@Me() user: User, @Input(pushRemoveSchema) body: z.output<typeof pushRemoveSchema>): Promise<void> {
    await inbox.removePushSubscription(this.ctx, user.id, body.endpoint);
  }

  @Patch(":id/read")
  @HttpCode(204)
  async read(@Me() user: User, @Id() id: string): Promise<void> {
    await inbox.markRead(this.ctx, user.id, id);
  }
}

@ApiTags("Assistance")
@ApiCookieAuth()
@Controller("support")
export class SupportController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Post("tickets")
  @ApiOperation({ summary: "Ouvre une demande d'assistance (CDC 15.1)" })
  create(@Me() user: User, @Input(ticketSchema) body: z.output<typeof ticketSchema>) {
    return support.createTicket(this.ctx, user.id, body);
  }

  @Get("tickets")
  list(@Me() user: User, @Filters(pageQuery) query: z.output<typeof pageQuery>) {
    return support.listTickets(this.ctx, user.id, query);
  }

  @Post("files")
  @Uploaded("support")
  attach(@Me() user: User, @UploadedFile() file: Upload | undefined) {
    return users.storeFile(this.ctx, user.id, "support", required(file));
  }

  @Get("tickets/:id")
  detail(@Me() user: User, @Id() id: string) {
    return support.readTicket(this.ctx, user.id, id);
  }

  @Get("tickets/:id/messages")
  async messages(@Me() user: User, @Id() id: string) {
    return (await support.readTicket(this.ctx, user.id, id)).messages;
  }

  @Post("tickets/:id/messages")
  @HttpCode(204)
  async reply(@Me() user: User, @Id() id: string, @Input(ticketMessageSchema) body: z.output<typeof ticketMessageSchema>): Promise<void> {
    await support.replyTicket(this.ctx, user.id, id, body);
  }

  @Post("tickets/:id/close")
  @HttpCode(204)
  async close(@Me() user: User, @Id() id: string): Promise<void> {
    await support.closeTicket(this.ctx, user.id, id);
  }
}

@ApiTags("Contestations")
@ApiCookieAuth()
@Controller("disputes")
export class DisputesController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  list(@Me() user: User) {
    return disputes.listDisputes(this.ctx, user.id);
  }

  @Post()
  @ApiOperation({ summary: "Conteste un refus, une annulation, un retrait ou une décision sur le compte (CDC 12.5)" })
  open(@Me() user: User, @Input(disputeSchema) body: z.output<typeof disputeSchema>) {
    return disputes.openDispute(this.ctx, user.id, body);
  }
}

@ApiTags("Parrainage")
@ApiCookieAuth()
@Controller("referral")
export class ReferralController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @ApiOperation({ summary: "Code, lien, filleuls et bonus (CDC 13)" })
  overview(@Me() user: User) {
    return referrals.referralOverview(this.ctx, user.id);
  }
}

@ApiTags("Fichiers")
@ApiCookieAuth()
@Controller("files")
export class FilesController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get(":id")
  @ApiOperation({ summary: "Fichier du titulaire, ou de l'équipe si sa permission couvre cet usage" })
  async read(@CurrentSession() session: Session, @Id() id: string, @Res({ passthrough: true }) response: Response) {
    const { file, data } = await users.readFile(this.ctx, id, { id: session.user.id, permissions: session.permissions });
    return download(response, { name: file.name, mime: file.mime, data }, file.mime.startsWith("image/"));
  }
}
