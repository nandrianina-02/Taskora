import { Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { fraud, jobs, lists, operations, system, type Actor, type Context } from "@taskora/core";
import { asLocale, CONTENT_SLUGS } from "@taskora/shared";
import {
  adminAccessQuery,
  adminAuditQuery,
  adminFraudQuery,
  blockedEntitySchema,
  categoryUpdateSchema,
  contentPageSchema,
  countryUpdateSchema,
  faqSchema,
  flagSchema,
  fraudDecisionSchema,
  incidentSchema,
  jobRunSchema,
  pageQuery,
  settingsUpdateSchema,
  z,
} from "@taskora/validation";
import { ActorOf, CONTEXT, Filters, Id, Input, Need } from "../../http/decorators.js";

const slugSchema = z.enum(CONTENT_SLUGS);
const contactsQuery = pageQuery.extend({ handled: z.stringbool().optional() });
const moderationSchema = z.object({ approved: z.boolean() });

@ApiTags("Administration : antifraude")
@ApiCookieAuth()
@Controller("admin/fraud")
export class AdminFraudController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("fraud.read")
  @ApiOperation({ summary: "Signaux et niveaux de risque (CDC 12.2)" })
  list(@Filters(adminFraudQuery) query: z.output<typeof adminFraudQuery>) {
    return operations.listFraud(this.ctx, query);
  }

  @Post(":id/decision")
  @HttpCode(204)
  @Need("fraud.manage")
  @ApiOperation({ summary: "Décision tracée ; un VPN seul n'est jamais une preuve (CDC 12.1)" })
  async decide(@Id() id: string, @Input(fraudDecisionSchema) body: z.output<typeof fraudDecisionSchema>, @ActorOf() actor: Actor): Promise<void> {
    await fraud.decideFraudEvent(this.ctx, id, body, actor);
  }

  @Get("blocks")
  @Need("fraud.read")
  blocks() {
    return lists.listBlocks(this.ctx);
  }

  @Post("blocks")
  @HttpCode(204)
  @Need("fraud.manage")
  async block(@Input(blockedEntitySchema) body: z.output<typeof blockedEntitySchema>, @ActorOf() actor: Actor): Promise<void> {
    await operations.saveBlock(this.ctx, body, actor);
  }

  @Delete("blocks/:id")
  @HttpCode(204)
  @Need("fraud.manage")
  async unblock(@Id() id: string, @ActorOf() actor: Actor): Promise<void> {
    await operations.removeBlock(this.ctx, id, actor);
  }
}

@ApiTags("Administration : contenu")
@ApiCookieAuth()
@Controller("admin/content")
export class AdminContentController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("pages/:slug")
  @Need("content.manage")
  versions(@Param("slug") slug: string) {
    return lists.listPageVersions(this.ctx, slugSchema.parse(slug));
  }

  @Post("pages/:slug/:locale")
  @Need("content.manage")
  @ApiOperation({ summary: "Publie une nouvelle version ; l'ancienne reste consultable (CDC 21.3)" })
  publish(@Param("slug") slug: string, @Param("locale") locale: string, @Input(contentPageSchema) body: z.output<typeof contentPageSchema>, @ActorOf() actor: Actor) {
    return system.publishPage(this.ctx, slugSchema.parse(slug), asLocale(locale), body, actor);
  }

  @Get("faq")
  @Need("content.manage")
  faq() {
    return lists.listFaqAdmin(this.ctx);
  }

  @Post("faq")
  @Need("content.manage")
  @ApiOperation({ summary: "FAQ modifiable sans développeur (CDC 15.2)" })
  createFaq(@Input(faqSchema) body: z.output<typeof faqSchema>, @ActorOf() actor: Actor) {
    return system.saveFaq(this.ctx, null, body, actor);
  }

  @Put("faq/:id")
  @Need("content.manage")
  updateFaq(@Id() id: string, @Input(faqSchema) body: z.output<typeof faqSchema>, @ActorOf() actor: Actor) {
    return system.saveFaq(this.ctx, id, body, actor);
  }

  @Delete("faq/:id")
  @HttpCode(204)
  @Need("content.manage")
  async removeFaq(@Id() id: string, @ActorOf() actor: Actor): Promise<void> {
    await system.removeFaq(this.ctx, id, actor);
  }

  @Get("incidents")
  @Need("content.manage")
  incidents() {
    return lists.listIncidents(this.ctx);
  }

  @Post("incidents")
  @Need("content.manage")
  @ApiOperation({ summary: "Incident affiché sur la page de statut" })
  createIncident(@Input(incidentSchema) body: z.output<typeof incidentSchema>, @ActorOf() actor: Actor) {
    return system.saveIncident(this.ctx, null, body, actor);
  }

  @Put("incidents/:id")
  @Need("content.manage")
  updateIncident(@Id() id: string, @Input(incidentSchema) body: z.output<typeof incidentSchema>, @ActorOf() actor: Actor) {
    return system.saveIncident(this.ctx, id, body, actor);
  }

  @Get("testimonials")
  @Need("content.manage")
  testimonials(@Query("approved") approved: string | undefined) {
    return lists.listTestimonials(this.ctx, approved === undefined ? undefined : approved === "true");
  }

  @Post("testimonials/:id")
  @HttpCode(204)
  @Need("content.manage")
  async moderate(@Id() id: string, @Input(moderationSchema) body: z.output<typeof moderationSchema>, @ActorOf() actor: Actor): Promise<void> {
    await system.moderateTestimonial(this.ctx, id, body.approved, actor);
  }

  @Get("contacts")
  @Need("support.read")
  contacts(@Filters(contactsQuery) query: z.output<typeof contactsQuery>) {
    return lists.listContacts(this.ctx, query);
  }

  @Post("contacts/:id/handled")
  @HttpCode(204)
  @Need("support.reply")
  async handled(@Id() id: string, @ActorOf() actor: Actor): Promise<void> {
    await system.handleContact(this.ctx, id, actor);
  }
}

@ApiTags("Administration : paramètres")
@ApiCookieAuth()
@Controller("admin/settings")
export class AdminSettingsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("settings.read")
  @ApiOperation({ summary: "Paramètres, drapeaux, pays, catégories, avec leur historique (CDC 16.7)" })
  view() {
    return system.settingsView(this.ctx);
  }

  @Patch()
  @Need("settings.manage")
  @ApiOperation({ summary: "Modifie des paramètres, avec motif ; les financiers exigent leur permission" })
  update(@Input(settingsUpdateSchema) body: z.output<typeof settingsUpdateSchema>, @ActorOf() actor: Actor) {
    return system.updateSettings(this.ctx, body, actor);
  }

  @Put("flags/:key")
  @HttpCode(204)
  @Need("settings.manage")
  async flag(@Param("key") key: string, @Input(flagSchema) body: z.output<typeof flagSchema>, @ActorOf() actor: Actor): Promise<void> {
    await system.setFlag(this.ctx, z.string().regex(/^[a-z_]{2,40}$/).parse(key), body.enabled, actor);
  }

  @Patch("countries/:code")
  @HttpCode(204)
  @Need("settings.manage")
  async country(@Param("code") code: string, @Input(countryUpdateSchema) body: z.output<typeof countryUpdateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await system.updateCountry(this.ctx, z.string().regex(/^[A-Z]{2}$/).parse(code.toUpperCase()), body, actor);
  }

  @Patch("categories/:code")
  @HttpCode(204)
  @Need("settings.manage")
  async category(@Param("code") code: string, @Input(categoryUpdateSchema) body: z.output<typeof categoryUpdateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await system.updateCategory(this.ctx, z.string().regex(/^[A-Z_]{2,40}$/).parse(code), body, actor);
  }
}

@ApiTags("Administration : système")
@ApiCookieAuth()
@Controller("admin/system")
export class AdminSystemController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("audit")
  @Need("audit.read")
  @ApiOperation({ summary: "Journal des actions : toute modification financière y figure (CDC 16.7)" })
  audit(@Filters(adminAuditQuery) query: z.output<typeof adminAuditQuery>) {
    return system.listAudit(this.ctx, query);
  }

  @Get("access")
  @Need("audit.read")
  access(@Filters(adminAccessQuery) query: z.output<typeof adminAccessQuery>) {
    return system.listAccessLog(this.ctx, query);
  }

  @Get("jobs")
  @Need("system.manage")
  @ApiOperation({ summary: "Tâches programmées et leur dernière exécution (CDC 22)" })
  jobs() {
    return lists.listJobs(this.ctx);
  }

  @Post("jobs/:name/run")
  @Need("system.manage")
  @ApiOperation({ summary: "Relance une tâche ; chacune peut tourner plusieurs fois sans doublon" })
  async run(@Param("name") name: string, @Input(jobRunSchema) body: z.output<typeof jobRunSchema>, @ActorOf() actor: Actor) {
    const known = z.enum(Object.keys(jobs.JOBS) as [string, ...string[]]).parse(name);
    return { result: (await lists.runJobManually(this.ctx, known, body, actor)) ?? null };
  }

  @Put("jobs/:name")
  @HttpCode(204)
  @Need("system.manage")
  async toggle(@Param("name") name: string, @Input(flagSchema) body: z.output<typeof flagSchema>, @ActorOf() actor: Actor): Promise<void> {
    await lists.setJobEnabled(this.ctx, name, body.enabled, actor);
  }
}
