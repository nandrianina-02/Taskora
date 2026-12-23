import { All, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { conversions, payouts, platformAnalytics, publicContent, support, system, users, type Context, type Origin } from "@taskora/core";
import { CONTENT_SLUGS, type Locale } from "@taskora/shared";
import { contactSchema, z } from "@taskora/validation";
import { CONTEXT, DuringMaintenance, Filters, From, Input, Lang, NoCsrf, Public } from "../http/decorators.js";
import type { ApiRequest } from "../http/request.js";

/*
 * Plafond de l'aperçu public : sans compte, on montre de quoi choisir de
 * s'inscrire, pas le catalogue entier, qui reste filtré par pays une fois
 * connecté.
 */
const offersPreview = z.object({ limit: z.coerce.number().int().min(1).max(24).default(6) });

/** Contenu du site public (CDC 3) : aucune session requise, rien de personnel. */
@ApiTags("Public")
@Public()
@Controller("public")
export class PublicController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @DuringMaintenance()
  @Get("settings")
  @ApiOperation({ summary: "Réglages publics : répartition des gains, seuils, fonctions ouvertes" })
  settings() {
    return publicContent.publicSettings(this.ctx);
  }

  @Get("stats")
  @ApiOperation({ summary: "Statistiques vérifiables, ou null tant que le volume est trop faible (CDC 3.1)" })
  async stats() {
    return { stats: await platformAnalytics.publicStats(this.ctx) };
  }

  @Get("countries")
  countries() {
    return publicContent.publicCountries(this.ctx);
  }

  @Get("categories")
  categories() {
    return publicContent.publicCategories(this.ctx);
  }

  @Get("offers")
  @ApiOperation({ summary: "Aperçu de missions actives, pour l'accueil (6) et la page Missions (jusqu'à 24)" })
  offers(@Lang() locale: Locale, @Filters(offersPreview) query: z.output<typeof offersPreview>) {
    return publicContent.publicOffers(this.ctx, locale, query.limit);
  }

  @Get("payout-channels")
  channels() {
    return publicContent.publicChannels(this.ctx);
  }

  @Get("testimonials")
  testimonials() {
    return publicContent.publicTestimonials(this.ctx);
  }

  @Get("faq")
  faq(@Lang() locale: Locale) {
    return system.faqList(this.ctx, locale);
  }

  @Get("pages")
  pages() {
    return CONTENT_SLUGS;
  }

  @Get("pages/:slug")
  @ApiOperation({ summary: "Texte juridique publié, dans sa dernière version" })
  page(@Param("slug") slug: string, @Lang() locale: Locale) {
    return system.publishedPage(this.ctx, slug, locale);
  }

  @DuringMaintenance()
  @Get("status")
  @ApiOperation({ summary: "Page de statut : composants mesurés et incidents (CDC 3.2)" })
  status() {
    return system.statusPage(this.ctx);
  }

  @Post("contact")
  @HttpCode(202)
  async contact(@Input(contactSchema) body: z.output<typeof contactSchema>, @Lang() locale: Locale, @From() origin: Origin) {
    await support.receiveContact(this.ctx, body, locale, origin);
    return { status: "received" };
  }
}

const headersOf = (request: ApiRequest): Record<string, string> =>
  Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => (typeof value === "string" ? [[key.toLowerCase(), value]] : Array.isArray(value) ? [[key.toLowerCase(), value.join(",")]] : [])));

const rawOf = (request: ApiRequest): string => (Buffer.isBuffer(request.body) ? request.body.toString("utf8") : "");

/**
 * Notifications des partenaires et des prestataires (CDC 7.4, 10.5). Elles
 * restent ouvertes pendant une maintenance : une conversion perdue serait un
 * gain perdu pour le membre.
 */
@ApiTags("Notifications serveur à serveur")
@Public()
@NoCsrf()
@DuringMaintenance()
@Controller("webhooks")
export class WebhooksController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  private reply(response: Response, answer: { status: number; body: string; contentType?: string }): void {
    response.status(answer.status).type(answer.contentType ?? "text/plain").send(answer.body);
  }

  @Post("payments/:provider")
  @ApiOperation({ summary: "Notification d'un prestataire de paiement" })
  async payment(@Param("provider") provider: string, @Req() request: ApiRequest, @Res() response: Response): Promise<void> {
    const result = await payouts.receivePaymentWebhook(this.ctx, provider.slice(0, 40), { headers: headersOf(request), rawBody: rawOf(request), ip: request.ip });
    this.reply(response, { status: result === "invalid" ? 401 : 200, body: result });
  }

  @Post("kyc")
  @ApiOperation({ summary: "Décision du prestataire de vérification d'identité" })
  async identity(@Req() request: ApiRequest, @Res() response: Response): Promise<void> {
    const result = await users.receiveIdentityWebhook(this.ctx, { rawBody: rawOf(request), signature: request.get("x-signature"), ip: request.ip });
    this.reply(response, { status: result === "invalid" ? 401 : 200, body: result });
  }

  /** GET ou POST selon le partenaire : la signature porte souvent sur l'adresse complète. */
  @All(":partner")
  @ApiOperation({ summary: "Notification de conversion d'un partenaire (postback)" })
  async partner(@Param("partner") slug: string, @Req() request: ApiRequest, @Res() response: Response): Promise<void> {
    if (!["GET", "POST"].includes(request.method)) return this.reply(response, { status: 405, body: "method not allowed" });
    const index = request.originalUrl.indexOf("?");
    const rawQuery = index >= 0 ? request.originalUrl.slice(index) : "";
    const query = Object.fromEntries(new URLSearchParams(rawQuery));
    const answer = await conversions.receiveWebhook(this.ctx, { slug: slug.slice(0, 60), method: request.method, rawQuery, query, headers: headersOf(request), rawBody: rawOf(request), ip: request.ip });
    this.reply(response, answer);
  }
}

/** Sondes de l'hébergeur et métriques de supervision (CDC 18.1, 27). */
@Public()
@NoCsrf()
@DuringMaintenance()
@Controller()
export class HealthController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("health")
  @ApiExcludeEndpoint()
  live() {
    return { status: "ok" };
  }

  @Get("health/ready")
  @ApiExcludeEndpoint()
  async ready(@Res({ passthrough: true }) response: Response) {
    const checks: Record<string, boolean> = {};
    checks.database = await this.ctx.db.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );
    checks.store = await this.ctx.store.increment("health:probe", 5).then(
      () => true,
      () => false,
    );
    const ok = Object.values(checks).every(Boolean);
    response.status(ok ? 200 : 503);
    return { status: ok ? "ready" : "degraded", checks };
  }
}
