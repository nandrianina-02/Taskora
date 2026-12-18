import { Controller, Delete, Get, HttpCode, Inject, Patch, Post, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { payouts, receipts, wallet, withdrawals, type Context, type Origin } from "@taskora/core";
import type { User } from "@taskora/database";
import type { Locale } from "@taskora/shared";
import { pageQuery, updateWithdrawalMethodSchema, withdrawalMethodSchema, withdrawalQuoteSchema, withdrawalRequestSchema, z } from "@taskora/validation";
import { CONTEXT, Filters, From, Id, Input, Lang, Me } from "../http/decorators.js";
import { download } from "../http/files.js";

@ApiTags("Retraits")
@ApiCookieAuth()
@Controller("withdrawals")
export class WithdrawalsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get("channels")
  @ApiOperation({ summary: "Moyens de retrait ouverts dans le pays du compte, avec frais et limites (CDC 10.1)" })
  channels(@Me() user: User) {
    return withdrawals.channelsFor(this.ctx, user.country);
  }

  @Get("blockers")
  @ApiOperation({ summary: "Ce qui empêche encore de retirer : vérification, délai de sécurité…" })
  blockers(@Me() user: User) {
    return withdrawals.accountBlockers(this.ctx, user);
  }

  @Get("methods")
  methods(@Me() user: User) {
    return withdrawals.listMethods(this.ctx, user.id);
  }

  @Post("methods")
  @ApiOperation({ summary: "Ajoute un moyen de paiement ; utilisable après un délai de sécurité (CDC 10.2)" })
  addMethod(@Me() user: User, @Input(withdrawalMethodSchema) body: z.output<typeof withdrawalMethodSchema>, @From() origin: Origin) {
    return withdrawals.addMethod(this.ctx, user, body, origin);
  }

  @Patch("methods/:id")
  @HttpCode(204)
  async updateMethod(@Me() user: User, @Id() id: string, @Input(updateWithdrawalMethodSchema) body: z.output<typeof updateWithdrawalMethodSchema>): Promise<void> {
    await withdrawals.updateMethod(this.ctx, user.id, id, body);
  }

  @Delete("methods/:id")
  @HttpCode(204)
  async removeMethod(@Me() user: User, @Id() id: string, @From() origin: Origin): Promise<void> {
    await withdrawals.removeMethod(this.ctx, user.id, id, origin);
  }

  @Post("quote")
  @HttpCode(200)
  @ApiOperation({ summary: "Frais, taux et montant reçu, avant de confirmer" })
  quote(@Me() user: User, @Input(withdrawalQuoteSchema) body: z.output<typeof withdrawalQuoteSchema>) {
    return withdrawals.quoteWithdrawal(this.ctx, user, body);
  }

  @Get()
  list(@Me() user: User, @Filters(pageQuery) query: z.output<typeof pageQuery>) {
    return wallet.listWithdrawals(this.ctx, user.id, query);
  }

  @Post()
  @ApiOperation({ summary: "Demande de retrait ; « clientKey » rend le double clic sans effet (CDC 10.4)" })
  async request(@Me() user: User, @Input(withdrawalRequestSchema) body: z.output<typeof withdrawalRequestSchema>, @From() origin: Origin) {
    // La ligne brute porte la destination chiffrée et les motifs internes de
    // vérification : le membre reçoit la même vue que sur la page du retrait.
    const created = await withdrawals.requestWithdrawal(this.ctx, user, body, origin);
    return wallet.readWithdrawal(this.ctx, user.id, created.id);
  }

  @Get(":id")
  detail(@Me() user: User, @Id() id: string) {
    return wallet.readWithdrawal(this.ctx, user.id, id);
  }

  @Post(":id/cancel")
  @HttpCode(204)
  async cancel(@Me() user: User, @Id() id: string, @From() origin: Origin): Promise<void> {
    await payouts.cancelWithdrawal(this.ctx, user.id, id, origin);
  }

  @Get(":id/receipt")
  @ApiProduces("application/pdf")
  async receipt(@Me() user: User, @Id() id: string, @Lang() locale: Locale, @Res({ passthrough: true }) response: Response) {
    const file = await receipts.withdrawalReceipt(this.ctx, user.id, id, locale);
    return download(response, { ...file, mime: "application/pdf" });
  }
}
