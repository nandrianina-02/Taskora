import "reflect-metadata";
import { Module, type DynamicModule, type LoggerService } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type { Context } from "@taskora/core";
import { CONTEXT } from "./http/decorators.js";
import { ErrorFilter } from "./http/errors.js";
import { AccessGuard } from "./http/guard.js";
import { AdminAccessLog, requestMiddleware } from "./http/middleware.js";
import { CSRF_HEADER } from "./http/request.js";
import { AuthController } from "./modules/auth.controller.js";
import { DisputesController, FilesController, NotificationsController, ReferralController, SupportController } from "./modules/member.controller.js";
import { MetricsController } from "./modules/metrics.controller.js";
import { OffersController } from "./modules/offers.controller.js";
import { HealthController, PublicController, WebhooksController } from "./modules/public.controller.js";
import { UsersController } from "./modules/users.controller.js";
import { ConversionsController, WalletController } from "./modules/wallet.controller.js";
import { WithdrawalsController } from "./modules/withdrawals.controller.js";
import { AdminMissionsController, AdminPartnersController } from "./modules/admin/catalog.controller.js";
import { AdminFinanceController, AdminReportsController, AdminWithdrawalsController } from "./modules/admin/money.controller.js";
import { AdminOverviewController, AdminSupportController, AdminUsersController } from "./modules/admin/people.controller.js";
import { AdminContentController, AdminFraudController, AdminSettingsController, AdminSystemController } from "./modules/admin/system.controller.js";

/**
 * Modules du CDC 18.2, regroupés par contrôleur : la logique vit dans
 * @taskora/core, l'API ne fait que traduire HTTP en appels de fonctions.
 */
const CONTROLLERS = [
  AuthController,
  UsersController,
  OffersController,
  ConversionsController,
  WalletController,
  WithdrawalsController,
  NotificationsController,
  SupportController,
  DisputesController,
  ReferralController,
  FilesController,
  PublicController,
  WebhooksController,
  HealthController,
  MetricsController,
  AdminOverviewController,
  AdminUsersController,
  AdminSupportController,
  AdminPartnersController,
  AdminMissionsController,
  AdminWithdrawalsController,
  AdminFinanceController,
  AdminReportsController,
  AdminFraudController,
  AdminContentController,
  AdminSettingsController,
  AdminSystemController,
];

@Module({})
export class AppModule {
  static with(ctx: Context): DynamicModule {
    return {
      module: AppModule,
      controllers: CONTROLLERS,
      providers: [
        { provide: CONTEXT, useValue: ctx },
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ErrorFilter },
        { provide: APP_INTERCEPTOR, useClass: AdminAccessLog },
      ],
    };
  }
}

/** Les messages de NestJS passent par le même journal que le reste. */
function nestLogger(ctx: Context): LoggerService {
  const logger = ctx.logger.child({ component: "nest" });
  return {
    log: (message: unknown) => logger.debug(String(message)),
    error: (message: unknown, trace?: string) => logger.error({ trace }, String(message)),
    warn: (message: unknown) => logger.warn(String(message)),
    debug: (message: unknown) => logger.debug(String(message)),
    verbose: (message: unknown) => logger.trace(String(message)),
  };
}

export function openApi(app: NestExpressApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle("API Taskora")
    .setDescription(
      [
        "API REST de Taskora (CDC 20). Les montants sont en micro-dollars, écrits en chaîne : 1 USD = \"1000000\".",
        "Le navigateur s'authentifie par cookie et doit envoyer l'en-tête `x-taskora-csrf: 1` sur toute écriture ;",
        "l'application mobile envoie `x-taskora-client: app`, reçoit le jeton et le renvoie en `Authorization: Bearer`.",
        "Les erreurs ont toujours la forme `{ error: { code, message, details?, requestId } }`.",
      ].join(" "),
    )
    .setVersion("1.0")
    .addCookieAuth("taskora_session")
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, builder);
}

export async function createApp(ctx: Context): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(ctx), { bodyParser: false, logger: nestLogger(ctx), abortOnError: false });
  const config = ctx.config;

  app.set("trust proxy", config.TRUST_PROXY);
  app.disable("x-powered-by");
  // Les montants sont des bigint : écrits en chaîne, sans perte de précision.
  app.set("json replacer", (_key: string, value: unknown) => (typeof value === "bigint" ? value.toString() : value));

  const apiHeaders = helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: "same-site" } });
  const docsHeaders = helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:"] } } });
  app.use((request: Request, response: Response, next: NextFunction) => (request.path.startsWith("/api/docs") ? docsHeaders : apiHeaders)(request, response, next));

  app.enableCors({
    origin: config.origins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["content-type", "authorization", CSRF_HEADER, "x-taskora-locale", "x-taskora-device", "x-taskora-client", "x-request-id"],
    exposedHeaders: ["x-request-id", "retry-after", "content-disposition"],
    maxAge: 600,
  });

  app.use(cookieParser());
  // Les signatures des partenaires portent sur le corps exact : on le garde brut.
  app.use("/api/v1/webhooks", express.raw({ type: () => true, limit: "1mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.use(requestMiddleware(ctx));

  app.setGlobalPrefix("api/v1", { exclude: ["health", "health/ready", "metrics"] });
  if (!config.isProduction) {
    SwaggerModule.setup("api/docs", app, () => openApi(app), { jsonDocumentUrl: "api/docs.json", customSiteTitle: "API Taskora" });
  }
  await app.init();
  return app;
}
