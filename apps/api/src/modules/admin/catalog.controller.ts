import { Controller, Get, HttpCode, Inject, Patch, Post, Put } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { conversions, lists, operations, partners, system, tasks, type Actor, type Context } from "@taskora/core";
import {
  adminConversionsQuery,
  adminOffersQuery,
  adminSubmissionsQuery,
  adminWebhooksQuery,
  conversionDecisionSchema,
  manualTaskSchema,
  offerUpdateSchema,
  pageQuery,
  partnerComplianceSchema,
  partnerCredentialsSchema,
  partnerSchema,
  partnerStatusSchema,
  partnerUpdateSchema,
  submissionReviewSchema,
  z,
} from "@taskora/validation";
import { ActorOf, CONTEXT, Filters, Id, Input, Need } from "../../http/decorators.js";

const taskStatusSchema = z.object({ status: z.enum(["ACTIVE", "PAUSED"]) });

@ApiTags("Administration : partenaires")
@ApiCookieAuth()
@Controller("admin/partners")
export class AdminPartnersController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("partners.read")
  list() {
    return lists.listPartners(this.ctx);
  }

  @Get("adapters")
  @Need("partners.read")
  @ApiOperation({ summary: "Connecteurs disponibles et clés attendues (CDC 7.1)" })
  adapters() {
    return this.ctx.partners.list().map((adapter) => ({ key: adapter.key, name: adapter.name, documentationUrl: adapter.documentationUrl, capabilities: adapter.capabilities, credentials: adapter.credentials, settings: adapter.settings }));
  }

  @Post()
  @Need("partners.manage")
  @ApiOperation({ summary: "Ajoute un partenaire sans toucher au cœur (CDC 32)" })
  create(@Input(partnerSchema) body: z.output<typeof partnerSchema>, @ActorOf() actor: Actor) {
    return partners.createPartner(this.ctx, body, actor);
  }

  @Get(":id")
  @Need("partners.read")
  @ApiOperation({ summary: "Détail : clés masquées, adresse de notification, revenus, commissions, erreurs (CDC 7.2)" })
  detail(@Id() id: string) {
    return partners.partnerDetail(this.ctx, id);
  }

  @Patch(":id")
  @HttpCode(204)
  @Need("partners.manage")
  async update(@Id() id: string, @Input(partnerUpdateSchema) body: z.output<typeof partnerUpdateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await partners.updatePartner(this.ctx, id, body, actor);
  }

  @Put(":id/credentials")
  @HttpCode(204)
  @Need("partners.secrets")
  @ApiOperation({ summary: "Enregistre des clés, chiffrées ; elles ne sont plus jamais relues en clair" })
  async credentials(@Id() id: string, @Input(partnerCredentialsSchema) body: z.output<typeof partnerCredentialsSchema>, @ActorOf() actor: Actor): Promise<void> {
    await partners.setCredentials(this.ctx, id, body.credentials, actor);
  }

  @Put(":id/compliance")
  @Need("partners.manage")
  @ApiOperation({ summary: "Liste de conformité à confirmer avant toute activation (CDC 25)" })
  compliance(@Id() id: string, @Input(partnerComplianceSchema) body: z.output<typeof partnerComplianceSchema>, @ActorOf() actor: Actor) {
    return partners.setCompliance(this.ctx, id, body.items, actor);
  }

  @Post(":id/status")
  @HttpCode(204)
  @Need("partners.manage")
  async status(@Id() id: string, @Input(partnerStatusSchema) body: z.output<typeof partnerStatusSchema>, @ActorOf() actor: Actor): Promise<void> {
    await partners.setPartnerStatus(this.ctx, id, body.status, body.reason, actor);
  }

  @Post(":id/test")
  @HttpCode(200)
  @Need("partners.manage")
  test(@Id() id: string) {
    return partners.testPartner(this.ctx, id);
  }

  @Post(":id/sync")
  @HttpCode(202)
  @Need("partners.manage")
  async sync(@Id() id: string) {
    await this.ctx.queue.add("offers", "offers.sync", { partnerId: id }, { jobId: `sync:${id}:${Date.now()}` });
    return { status: "queued" };
  }
}

@ApiTags("Administration : missions")
@ApiCookieAuth()
@Controller("admin")
export class AdminMissionsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("offers")
  @Need("offers.read")
  offers(@Filters(adminOffersQuery) query: z.output<typeof adminOffersQuery>) {
    return operations.listAdminOffers(this.ctx, query);
  }

  @Patch("offers/:id")
  @HttpCode(204)
  @Need("offers.manage")
  async updateOffer(@Id() id: string, @Input(offerUpdateSchema) body: z.output<typeof offerUpdateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await operations.updateOffer(this.ctx, id, body, actor);
  }

  @Get("tasks")
  @Need("offers.read")
  tasks(@Filters(pageQuery) query: z.output<typeof pageQuery>) {
    return operations.listTasks(this.ctx, query);
  }

  @Post("tasks")
  @Need("tasks.manage")
  @ApiOperation({ summary: "Crée une micro-tâche : consignes, places, échéance, formulaire, validation (CDC 6.1 F)" })
  createTask(@Input(manualTaskSchema) body: z.output<typeof manualTaskSchema>, @ActorOf() actor: Actor) {
    return tasks.createTask(this.ctx, body, actor);
  }

  @Get("tasks/:id")
  @Need("offers.read")
  task(@Id() id: string) {
    return operations.readTask(this.ctx, id);
  }

  @Put("tasks/:id")
  @HttpCode(204)
  @Need("tasks.manage")
  async updateTask(@Id() id: string, @Input(manualTaskSchema) body: z.output<typeof manualTaskSchema>, @ActorOf() actor: Actor): Promise<void> {
    await tasks.updateTask(this.ctx, id, body, actor);
  }

  @Post("tasks/:id/status")
  @HttpCode(204)
  @Need("tasks.manage")
  async taskStatus(@Id() id: string, @Input(taskStatusSchema) body: z.output<typeof taskStatusSchema>, @ActorOf() actor: Actor): Promise<void> {
    await tasks.closeTask(this.ctx, id, body.status, actor);
  }

  @Get("submissions")
  @Need("submissions.review")
  submissions(@Filters(adminSubmissionsQuery) query: z.output<typeof adminSubmissionsQuery>) {
    return operations.listSubmissions(this.ctx, query);
  }

  @Post("submissions/:id/review")
  @HttpCode(204)
  @Need("submissions.review")
  @ApiOperation({ summary: "Valide ou refuse, avec motif ; le refus reste contestable" })
  async review(@Id() id: string, @Input(submissionReviewSchema) body: z.output<typeof submissionReviewSchema>, @ActorOf() actor: Actor): Promise<void> {
    await tasks.reviewSubmission(this.ctx, id, body, actor);
  }

  @Get("conversions")
  @Need("conversions.read")
  conversions(@Filters(adminConversionsQuery) query: z.output<typeof adminConversionsQuery>) {
    return operations.listAdminConversions(this.ctx, query);
  }

  @Get("conversions/:id")
  @Need("conversions.read")
  conversion(@Id() id: string) {
    return operations.conversionFile(this.ctx, id);
  }

  @Post("conversions/:id/decision")
  @HttpCode(204)
  @Need("conversions.manage")
  @ApiOperation({ summary: "Valide, refuse, annule ou retient une conversion signalée (CDC 12.4)" })
  async decide(@Id() id: string, @Input(conversionDecisionSchema) body: z.output<typeof conversionDecisionSchema>, @ActorOf() actor: Actor): Promise<void> {
    await conversions.decideConversion(this.ctx, id, body.decision, body.reason, actor.id);
  }

  @Get("webhooks")
  @Need("partners.read")
  @ApiOperation({ summary: "Toutes les notifications reçues, valides ou non (CDC 7.4)" })
  webhooks(@Filters(adminWebhooksQuery) query: z.output<typeof adminWebhooksQuery>) {
    return system.listWebhooks(this.ctx, query);
  }

  @Get("webhooks/:id")
  @Need("partners.read")
  webhook(@Id() id: string) {
    return system.webhookFile(this.ctx, id);
  }

  @Post("webhooks/:id/replay")
  @HttpCode(202)
  @Need("system.manage")
  async replay(@Id() id: string) {
    await conversions.replayWebhook(this.ctx, id);
    return { status: "queued" };
  }
}
