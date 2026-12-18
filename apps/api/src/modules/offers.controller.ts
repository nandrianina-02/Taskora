import { Controller, Get, HttpCode, Inject, Post, UploadedFile } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { catalog, tasks, users, type Context, type Origin } from "@taskora/core";
import type { User } from "@taskora/database";
import type { Locale } from "@taskora/shared";
import { historyQuery, offersQuery, personalOfferSchema, submissionSchema, z } from "@taskora/validation";
import { CONTEXT, CurrentSession, Filters, From, Id, Input, Lang, Me } from "../http/decorators.js";
import { required, Uploaded, type Upload } from "../http/files.js";
import { isStaff, type Session } from "../http/request.js";

/**
 * Catalogue des missions (CDC 6). Les routes fixes sont déclarées avant
 * « :id », sinon « history » serait pris pour un identifiant.
 */
@ApiTags("Missions")
@ApiCookieAuth()
@Controller("offers")
export class OffersController {
  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  private viewer(user: User, session: Session) {
    return { user, staff: isStaff(session) };
  }

  @Get()
  @ApiOperation({ summary: "Missions disponibles dans le pays du compte, filtrées et triées (CDC 6.2)" })
  list(@Me() user: User, @CurrentSession() session: Session, @Filters(offersQuery) query: z.output<typeof offersQuery>, @Lang() locale: Locale) {
    return catalog.listOffers(this.ctx, this.viewer(user, session), query, locale);
  }

  @Get("history")
  @ApiOperation({ summary: "Historique des missions commencées, terminées ou expirées (CDC 6.5)" })
  history(@Me() user: User, @Filters(historyQuery) query: z.output<typeof historyQuery>, @Lang() locale: Locale) {
    return catalog.missionHistory(this.ctx, user.id, query, locale);
  }

  @Get("personal")
  @ApiOperation({ summary: "Enquêtes proposées à ce membre en particulier par les partenaires" })
  personal(@Me() user: User, @CurrentSession() session: Session, @From() origin: Origin) {
    return catalog.listPersonalOffers(this.ctx, this.viewer(user, session), origin);
  }

  @Post("personal/start")
  startPersonal(@Me() user: User, @CurrentSession() session: Session, @Input(personalOfferSchema) body: z.output<typeof personalOfferSchema>, @From() origin: Origin, @Lang() locale: Locale) {
    return catalog.startPersonalOffer(this.ctx, this.viewer(user, session), body, origin, locale);
  }

  @Post("proofs")
  @Uploaded("proof")
  @ApiOperation({ summary: "Justificatif d'une micro-tâche, à joindre ensuite à la réponse" })
  proof(@Me() user: User, @UploadedFile() file: Upload | undefined) {
    return users.storeFile(this.ctx, user.id, "proof", required(file));
  }

  @Get(":id")
  detail(@Me() user: User, @CurrentSession() session: Session, @Id() id: string, @Lang() locale: Locale) {
    return catalog.getOffer(this.ctx, this.viewer(user, session), id, locale);
  }

  @Post(":id/start")
  @HttpCode(200)
  @ApiOperation({ summary: "Démarre une mission : identifiant de clic unique et lien de suivi (CDC 6.4)" })
  start(@Me() user: User, @CurrentSession() session: Session, @Id() id: string, @From() origin: Origin, @Lang() locale: Locale) {
    return catalog.startOffer(this.ctx, this.viewer(user, session), id, origin, locale);
  }

  @Post(":id/submit")
  @ApiOperation({ summary: "Réponse à une micro-tâche (CDC 6.1 F)" })
  submit(@Me() user: User, @Id() id: string, @Input(submissionSchema) body: z.output<typeof submissionSchema>) {
    return tasks.submitTask(this.ctx, user.id, id, body);
  }
}
