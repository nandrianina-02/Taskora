import { Controller, Get, HttpCode, Inject, Param, Post, Put, Res, UploadedFile } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { adjustments, lists, operations, payouts, rates, reports, treasury, users, type Actor, type Context } from "@taskora/core";
import { parseUsd } from "@taskora/shared";
import {
  adjustmentSchema,
  adminAdjustmentsQuery,
  adminLedgerQuery,
  adminWithdrawalsQuery,
  campaignSchema,
  decisionSchema,
  exchangeRateSchema,
  manualPaymentSchema,
  payoutChannelCreateSchema,
  payoutChannelSchema,
  reportQuery,
  rewardRuleSchema,
  settlementSchema,
  treasurySchema,
  withdrawalReviewSchema,
  z,
} from "@taskora/validation";
import { ActorOf, CONTEXT, Filters, Id, Input, Need } from "../../http/decorators.js";
import { download, required, Uploaded, type Upload } from "../../http/files.js";

@ApiTags("Administration : retraits")
@ApiCookieAuth()
@Controller("admin/withdrawals")
export class AdminWithdrawalsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("withdrawals.read")
  list(@Filters(adminWithdrawalsQuery) query: z.output<typeof adminWithdrawalsQuery>) {
    return operations.listAdminWithdrawals(this.ctx, query);
  }

  @Get(":id")
  @Need("withdrawals.read")
  @ApiOperation({ summary: "Dossier : membre, risque, historique, paiements ; destination masquée" })
  file(@Id() id: string) {
    return operations.withdrawalFile(this.ctx, id);
  }

  @Post(":id/reveal")
  @HttpCode(200)
  @Need("withdrawals.pay")
  @ApiOperation({ summary: "Affiche la destination complète, pour un paiement manuel ; consultation journalisée" })
  reveal(@Id() id: string, @ActorOf() actor: Actor) {
    return operations.revealDestination(this.ctx, id, actor);
  }

  @Post(":id/review")
  @HttpCode(204)
  @Need("withdrawals.review")
  @ApiOperation({ summary: "Approuve ou rejette ; au-delà d'un seuil, une seconde personne approuve (CDC 10.4)" })
  async review(@Id() id: string, @Input(withdrawalReviewSchema) body: z.output<typeof withdrawalReviewSchema>, @ActorOf() actor: Actor): Promise<void> {
    await payouts.reviewWithdrawal(this.ctx, id, body, actor);
  }

  @Post(":id/send")
  @HttpCode(200)
  @Need("withdrawals.pay")
  @ApiOperation({ summary: "Transmet au prestataire ; jamais deux fois pour le même retrait (CDC 10.5)" })
  async send(@Id() id: string, @ActorOf() actor: Actor) {
    return { status: await payouts.sendPayout(this.ctx, id, actor) };
  }

  @Post("files")
  @Need("withdrawals.pay")
  @Uploaded("payment")
  @ApiOperation({ summary: "Dépose la preuve d'un virement manuel, à joindre ensuite au constat (proofFileId)" })
  proof(@UploadedFile() file: Upload | undefined, @ActorOf() actor: Actor) {
    return users.storeFile(this.ctx, actor.id, "payment", required(file));
  }

  @Post(":id/manual")
  @HttpCode(204)
  @Need("withdrawals.pay")
  @ApiOperation({ summary: "Constate un paiement fait à la main : référence obligatoire (CDC 10.5)" })
  async manual(@Id() id: string, @Input(manualPaymentSchema) body: z.output<typeof manualPaymentSchema>, @ActorOf() actor: Actor): Promise<void> {
    await payouts.recordManualPayment(this.ctx, id, body, actor);
  }
}

@ApiTags("Administration : finances")
@ApiCookieAuth()
@Controller("admin/finance")
export class AdminFinanceController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("treasury")
  @Need("finance.read")
  @ApiOperation({ summary: "Trésorerie : encaissé, à recevoir, dû aux membres, couverture (CDC 16.6)" })
  position() {
    return treasury.treasuryPosition(this.ctx);
  }

  @Post("treasury")
  @Need("finance.manage")
  movement(@Input(treasurySchema) body: z.output<typeof treasurySchema>, @ActorOf() actor: Actor) {
    return treasury.recordTreasury(this.ctx, body, actor);
  }

  @Get("settlements")
  @Need("finance.read")
  settlements() {
    return lists.listSettlements(this.ctx);
  }

  @Post("settlements")
  @Need("finance.manage")
  @ApiOperation({ summary: "Versement reçu d'un partenaire : la créance devient trésorerie, l'écart est tracé" })
  settle(@Input(settlementSchema) body: z.output<typeof settlementSchema>, @ActorOf() actor: Actor) {
    return treasury.recordSettlement(this.ctx, body, actor);
  }

  @Get("adjustments")
  @Need("wallets.read")
  adjustments(@Filters(adminAdjustmentsQuery) query: z.output<typeof adminAdjustmentsQuery>) {
    return operations.listAdjustments(this.ctx, query);
  }

  @Post("adjustments")
  @Need("adjustments.request")
  @ApiOperation({ summary: "Propose un ajustement motivé ; aucun solde ne change avant l'approbation (CDC 9.4)" })
  request(@Input(adjustmentSchema) body: z.output<typeof adjustmentSchema>, @ActorOf() actor: Actor) {
    return adjustments.requestAdjustment(this.ctx, { userId: body.userId, amountMicros: parseUsd(body.amount), reason: body.reason }, actor);
  }

  @Post("adjustments/:id/decision")
  @HttpCode(204)
  @Need("adjustments.approve")
  async decide(@Id() id: string, @Input(decisionSchema) body: z.output<typeof decisionSchema>, @ActorOf() actor: Actor): Promise<void> {
    await adjustments.decideAdjustment(this.ctx, id, body, actor);
  }

  @Get("ledger")
  @Need("wallets.read")
  @ApiOperation({ summary: "Registre à double entrée, en lecture seule" })
  ledger(@Filters(adminLedgerQuery) query: z.output<typeof adminLedgerQuery>) {
    return operations.listLedger(this.ctx, query);
  }

  @Get("rates")
  @Need("finance.read")
  rates() {
    return rates.latestRates(this.ctx);
  }

  @Post("rates")
  @HttpCode(204)
  @Need("finance.manage")
  @ApiOperation({ summary: "Taux saisi à la main, avec motif ; les retraits passés gardent le leur (CDC 17.3)" })
  async setRate(@Input(exchangeRateSchema) body: z.output<typeof exchangeRateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await rates.setManualRate(this.ctx, body, actor);
  }

  @Get("rules")
  @Need("finance.read")
  rules() {
    return lists.listRules(this.ctx);
  }

  @Post("rules")
  @Need("settings.financial")
  @ApiOperation({ summary: "Règle de répartition par partenaire, catégorie ou mission (CDC 8.1)" })
  createRule(@Input(rewardRuleSchema) body: z.output<typeof rewardRuleSchema>, @ActorOf() actor: Actor) {
    return treasury.saveRule(this.ctx, null, body, actor);
  }

  @Put("rules/:id")
  @Need("settings.financial")
  updateRule(@Id() id: string, @Input(rewardRuleSchema) body: z.output<typeof rewardRuleSchema>, @ActorOf() actor: Actor) {
    return treasury.saveRule(this.ctx, id, body, actor);
  }

  @Get("campaigns")
  @Need("finance.read")
  campaigns() {
    return lists.listCampaigns(this.ctx);
  }

  @Post("campaigns")
  @Need("growth.manage")
  @ApiOperation({ summary: "Promotion à budget plafonné (CDC 8.1)" })
  createCampaign(@Input(campaignSchema) body: z.output<typeof campaignSchema>, @ActorOf() actor: Actor) {
    return treasury.saveCampaign(this.ctx, null, body, actor);
  }

  @Put("campaigns/:id")
  @Need("growth.manage")
  updateCampaign(@Id() id: string, @Input(campaignSchema) body: z.output<typeof campaignSchema>, @ActorOf() actor: Actor) {
    return treasury.saveCampaign(this.ctx, id, body, actor);
  }

  @Get("channels")
  @Need("finance.read")
  channels() {
    return lists.listChannels(this.ctx);
  }

  @Post("channels")
  @HttpCode(204)
  @Need("settings.financial")
  @ApiOperation({ summary: "Nouveau moyen de retrait, fermé tant qu'il n'est pas confirmé (CDC 10.3)" })
  async createChannel(@Input(payoutChannelCreateSchema) body: z.output<typeof payoutChannelCreateSchema>, @ActorOf() actor: Actor): Promise<void> {
    await treasury.createChannel(this.ctx, body, actor);
  }

  @Put("channels/:code")
  @HttpCode(204)
  @Need("settings.financial")
  async updateChannel(@Param("code") code: string, @Input(payoutChannelSchema) body: z.output<typeof payoutChannelSchema>, @ActorOf() actor: Actor): Promise<void> {
    await treasury.updateChannel(this.ctx, z.string().regex(/^[A-Z0-9_]{2,40}$/).parse(code), body, actor);
  }
}

@ApiTags("Administration : rapports")
@ApiCookieAuth()
@Controller("admin/reports")
export class AdminReportsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @Need("reports.read")
  list() {
    return lists.listReports(this.ctx);
  }

  @Get("download")
  @Need("reports.read")
  @ApiProduces("text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/pdf")
  @ApiOperation({ summary: "Rapport à la demande, en CSV, Excel ou PDF (CDC 24)" })
  async build(@Filters(reportQuery) query: z.output<typeof reportQuery>, @Res({ passthrough: true }) response: Response) {
    return download(response, await reports.buildReport(this.ctx, query.kind, query.period, query.format));
  }

  @Post()
  @Need("reports.read")
  @ApiOperation({ summary: "Archive un rapport pour le retrouver plus tard" })
  store(@Input(reportQuery) body: z.output<typeof reportQuery>, @ActorOf() actor: Actor) {
    return reports.storeReport(this.ctx, body.kind, body.period, body.format, actor);
  }

  @Get(":id")
  @Need("reports.read")
  async read(@Id() id: string, @Res({ passthrough: true }) response: Response) {
    return download(response, await reports.readReport(this.ctx, id));
  }
}
