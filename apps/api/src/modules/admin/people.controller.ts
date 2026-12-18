import { Controller, Get, HttpCode, Inject, Param, Patch, Post, Put } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { adminUsers, auth, disputes, period, platformAnalytics, support, users, type Actor, type Context } from "@taskora/core";
import { adminDisputesQuery, adminReplySchema, adminTicketSchema, adminTicketsQuery, adminUsersQuery, changeCountrySchema, disputeDecisionSchema, noteSchema, periodQuery, roleDefinitionSchema, rolesSchema, userStatusSchema, verificationDecisionSchema, z } from "@taskora/validation";
import { ActorOf, CONTEXT, Filters, Id, Input, Need } from "../../http/decorators.js";

@ApiTags("Administration : vue d'ensemble")
@ApiCookieAuth()
@Controller("admin")
export class AdminOverviewController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("overview")
  @Need("dashboard.read")
  @ApiOperation({ summary: "Indicateurs clés sur une période (CDC 16.1)" })
  overview(@Filters(periodQuery) query: z.output<typeof periodQuery>) {
    return platformAnalytics.adminOverview(this.ctx, query);
  }

  @Get("queues")
  @Need("dashboard.read")
  @ApiOperation({ summary: "Ce qui attend une décision humaine" })
  queues() {
    return platformAnalytics.workQueues(this.ctx);
  }

  @Get("analytics/:kind")
  @Need("reports.read")
  @ApiOperation({ summary: "Analyses : partenaires, membres, missions, finances (CDC 24)" })
  analytics(@Param("kind") kind: string, @Filters(periodQuery) query: z.output<typeof periodQuery>) {
    const { from, to } = period.resolvePeriod(query, this.ctx.now(), "UTC");
    const report = z.enum(["partners", "users", "missions", "finance"]).parse(kind);
    if (report === "partners") return platformAnalytics.partnerReport(this.ctx, from, to);
    if (report === "users") return platformAnalytics.userReport(this.ctx, from, to);
    if (report === "missions") return platformAnalytics.missionReport(this.ctx, from, to);
    return platformAnalytics.financeReport(this.ctx, from, to);
  }
}

@ApiTags("Administration : membres")
@ApiCookieAuth()
@Controller("admin/users")
export class AdminUsersController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("users.read")
  list(@Filters(adminUsersQuery) query: z.output<typeof adminUsersQuery>) {
    return adminUsers.listUsers(this.ctx, query);
  }

  @Get("roles")
  @Need("users.read")
  roles() {
    return adminUsers.listRoles(this.ctx);
  }

  @Put("roles")
  @Need("roles.manage")
  @ApiOperation({ summary: "Crée ou modifie un rôle à partir des permissions (CDC 2.5)" })
  async saveRole(@Input(roleDefinitionSchema) body: z.output<typeof roleDefinitionSchema>, @ActorOf() actor: Actor) {
    await adminUsers.saveRole(this.ctx, body, actor);
    return adminUsers.listRoles(this.ctx);
  }

  @Get(":id")
  @Need("users.read")
  @ApiOperation({ summary: "Fiche complète : comptes, appareils, signaux, notes ; consultation journalisée" })
  file(@Id() id: string, @ActorOf() actor: Actor) {
    return adminUsers.userFile(this.ctx, id, actor);
  }

  @Post(":id/status")
  @HttpCode(204)
  @Need("users.manage")
  @ApiOperation({ summary: "Limiter, suspendre, fermer ou réactiver ; toujours motivé et contestable (CDC 12.4)" })
  async status(@Id() id: string, @Input(userStatusSchema) body: z.output<typeof userStatusSchema>, @ActorOf() actor: Actor): Promise<void> {
    await adminUsers.setUserStatus(this.ctx, id, body, actor);
  }

  @Post(":id/notes")
  @HttpCode(204)
  @Need("users.manage")
  async note(@Id() id: string, @Input(noteSchema) body: z.output<typeof noteSchema>, @ActorOf() actor: Actor): Promise<void> {
    await adminUsers.addNote(this.ctx, id, body.body, actor);
  }

  @Post(":id/country")
  @HttpCode(204)
  @Need("users.manage")
  async country(@Id() id: string, @Input(changeCountrySchema) body: z.output<typeof changeCountrySchema>, @ActorOf() actor: Actor): Promise<void> {
    await adminUsers.changeCountry(this.ctx, id, body, actor);
  }

  @Put(":id/roles")
  @HttpCode(204)
  @Need("roles.manage")
  async setRoles(@Id() id: string, @Input(rolesSchema) body: z.output<typeof rolesSchema>, @ActorOf() actor: Actor): Promise<void> {
    await adminUsers.setRoles(this.ctx, id, body.roles, actor);
  }

  @Post(":id/verification")
  @HttpCode(204)
  @Need("users.verify")
  async verification(@Id() id: string, @Input(verificationDecisionSchema) body: z.output<typeof verificationDecisionSchema>, @ActorOf() actor: Actor): Promise<void> {
    await users.decideVerification(this.ctx, id, body, actor);
  }

  @Post(":id/sessions/revoke")
  @Need("users.manage")
  async revokeSessions(@Id() id: string) {
    return { revoked: await auth.revokeSessions(this.ctx, id, { reason: "STAFF_REVOKED" }) };
  }
}

@ApiTags("Administration : assistance")
@ApiCookieAuth()
@Controller("admin")
export class AdminSupportController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("tickets")
  @Need("support.read")
  tickets(@Filters(adminTicketsQuery) query: z.output<typeof adminTicketsQuery>) {
    return support.staffTickets(this.ctx, query);
  }

  @Get("tickets/:id")
  @Need("support.read")
  ticket(@Id() id: string) {
    return support.staffTicket(this.ctx, id);
  }

  @Post("tickets/:id/messages")
  @HttpCode(204)
  @Need("support.reply")
  async reply(@Id() id: string, @Input(adminReplySchema) body: z.output<typeof adminReplySchema>, @ActorOf() actor: Actor): Promise<void> {
    await support.staffReply(this.ctx, id, body, actor);
  }

  @Patch("tickets/:id")
  @HttpCode(204)
  @Need("support.reply")
  @ApiOperation({ summary: "Statut, priorité, agent, escalade (CDC 15.1)" })
  async update(@Id() id: string, @Input(adminTicketSchema) body: z.output<typeof adminTicketSchema>, @ActorOf() actor: Actor): Promise<void> {
    await support.updateTicket(this.ctx, id, body, actor);
  }

  @Get("disputes")
  @Need("disputes.read")
  disputes(@Filters(adminDisputesQuery) query: z.output<typeof adminDisputesQuery>) {
    return disputes.staffDisputes(this.ctx, query);
  }

  @Post("disputes/:id/decision")
  @Need("disputes.manage")
  @ApiOperation({ summary: "Tranche une contestation ; une indemnisation devient un ajustement à approuver" })
  decide(@Id() id: string, @Input(disputeDecisionSchema) body: z.output<typeof disputeDecisionSchema>, @ActorOf() actor: Actor) {
    return disputes.decideDispute(this.ctx, id, body, actor);
  }
}
