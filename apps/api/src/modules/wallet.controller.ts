import { Controller, Get, Inject, Res } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { receipts, userAnalytics, wallet, type Context } from "@taskora/core";
import type { User } from "@taskora/database";
import type { Locale } from "@taskora/shared";
import { pageQuery, periodQuery, transactionsQuery, z } from "@taskora/validation";
import { CONTEXT, Filters, Id, Lang, Me } from "../http/decorators.js";
import { download } from "../http/files.js";

@ApiTags("Portefeuille")
@ApiCookieAuth()
@Controller("wallet")
export class WalletController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @ApiOperation({ summary: "Soldes disponible, en attente, bloqué, gagné et retiré (CDC 9.1)" })
  summary(@Me() user: User) {
    return wallet.walletSummary(this.ctx, user.id);
  }

  @Get("summary")
  @ApiOperation({ summary: "Évolution des gains et du solde sur une période (CDC 5.2)" })
  series(@Me() user: User, @Filters(periodQuery) query: z.output<typeof periodQuery>) {
    return userAnalytics.userSeries(this.ctx, user, query);
  }

  @Get("transactions")
  transactions(@Me() user: User, @Filters(transactionsQuery) query: z.output<typeof transactionsQuery>) {
    return wallet.listTransactions(this.ctx, user.id, query);
  }

  @Get("transactions/export")
  @ApiProduces("text/csv")
  @ApiOperation({ summary: "Historique filtré au format CSV (CDC 9.3)" })
  async exportCsv(@Me() user: User, @Filters(transactionsQuery) query: z.output<typeof transactionsQuery>, @Lang() locale: Locale, @Res({ passthrough: true }) response: Response) {
    const csv = await wallet.exportTransactions(this.ctx, user.id, query, locale);
    return download(response, { name: `taskora-operations-${new Date().toISOString().slice(0, 10)}.csv`, mime: "text/csv; charset=utf-8", data: Buffer.from(csv, "utf8") });
  }

  @Get("transactions/:id")
  transaction(@Me() user: User, @Id() id: string) {
    return wallet.readTransaction(this.ctx, user.id, id);
  }

  @Get("transactions/:id/receipt")
  @ApiProduces("application/pdf")
  @ApiOperation({ summary: "Reçu PDF d'une opération (CDC 9.3)" })
  async receipt(@Me() user: User, @Id() id: string, @Lang() locale: Locale, @Res({ passthrough: true }) response: Response) {
    const file = await receipts.transactionReceipt(this.ctx, user.id, id, locale);
    return download(response, { ...file, mime: "application/pdf" });
  }
}

@ApiTags("Conversions")
@ApiCookieAuth()
@Controller("conversions")
export class ConversionsController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  @Get()
  @ApiOperation({ summary: "Conversions reçues des partenaires pour ce membre" })
  list(@Me() user: User, @Filters(pageQuery) query: z.output<typeof pageQuery>) {
    return wallet.listConversions(this.ctx, user.id, query);
  }

  @Get(":id")
  detail(@Me() user: User, @Id() id: string) {
    return wallet.readConversion(this.ctx, user.id, id);
  }
}
