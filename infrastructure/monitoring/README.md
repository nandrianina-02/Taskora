# Supervision

Trois sources, chacune pour une question différente :

| Source | Répond à | Où |
|---|---|---|
| Métriques Prometheus | L'argent circule-t-il normalement ? | `GET /metrics` sur le réseau interne, jeton `INTERNAL_TOKEN` |
| Sondes de disponibilité | Un membre peut-il se connecter ? | Internes : `/health` (processus vivant), `/health/ready` (base et Redis joignables, 503 sinon). Externes : la page d'accueil et `/api/v1/public/status`. |
| Sentry | Quelle erreur, pour qui, depuis quand ? | `SENTRY_DSN` (API, workers) |

Les journaux sont en JSON (pino) sur la sortie standard. Chaque erreur rendue au
client porte un `requestId`, que l'on retrouve dans le journal et dans Sentry.
Aucune donnée personnelle sensible n'y figure : mots de passe, jetons, codes de
double authentification et coordonnées de paiement sont masqués.

## Mise en place

1. Déposer `INTERNAL_TOKEN` dans `/etc/prometheus/secrets/internal_token`
   (droits 0400, propriétaire Prometheus).
2. Charger [prometheus.yml](prometheus.yml) et [alerts.yml](alerts.yml) ;
   remplacer `taskora.example` par le domaine réel.
3. Ajouter `blackbox_exporter` (module `http_2xx`) pour les sondes et
   Alertmanager pour l'envoi : `critique` vers un canal qui réveille
   (SMS, appel), `attention` vers le courriel de l'équipe.
4. Si aucune pile Prometheus n'est disponible, un service de surveillance
   externe qui appelle `https://<domaine>/api/v1/public/status` toutes les minutes couvre
   déjà la disponibilité. Les alertes financières, elles, demandent les
   métriques.

## Ce que l'application surveille déjà seule

- **Contrôle du registre** chaque nuit (`ledger.check`, 02:30 UTC) : en cas
  d'écart, les retraits sont suspendus et `ALERT_EMAIL` est prévenu.
- **Réconciliation des paiements** toutes les dix minutes
  (`payouts.reconcile`) : un paiement à l'issue inconnue n'est jamais relancé
  avant que le prestataire ait confirmé son état.
- **Santé des partenaires** toutes les deux heures (`partners.check`).
- **Signalement des e-mails en échec** toutes les dix minutes (`emails.retry`).

## Métriques exposées

| Métrique | Sens |
|---|---|
| `taskora_ledger_issues` | Anomalies du dernier contrôle du registre. Doit rester à 0. |
| `taskora_ledger_last_check_seconds` | Horodatage du dernier contrôle. |
| `taskora_payments_unknown` | Paiements à l'issue inconnue. |
| `taskora_withdrawals_open{status}` | Retraits ouverts par statut. |
| `taskora_withdrawals_paused` | 1 si les retraits sont suspendus. |
| `taskora_webhooks_pending{status}` | Notifications partenaires non traitées. |
| `taskora_partners_failing` | Partenaires actifs injoignables. |
| `taskora_jobs_failing` | Tâches programmées dont la dernière exécution a échoué. |
| `taskora_emails_failed_last_hour` | E-mails en échec sur une heure. |
| `taskora_http_requests_total{method,status}` | Requêtes par méthode et classe de statut (`2xx`, `5xx`…). |
| `taskora_http_request_duration_ms_sum` / `_count` | Durée cumulée des requêtes. |
| `taskora_http_rate_limited_total` | Requêtes refusées par la limite globale. |
| `taskora_process_uptime_seconds`, `taskora_process_resident_memory_bytes` | État du processus. |

Les métriques métier sont mises en cache 30 secondes : relever plus souvent ne
sert à rien et charge la base.
