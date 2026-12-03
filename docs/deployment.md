# Deployment and recovery

The checked-in Compose stack is for local development. Production operations require TLS, private database and queue networking, production-grade secrets, and live delivery credentials.

## Configuration

Set `APP_ENV=production`, `MYSQL_CA`, `SMS_PROVIDER=twilio`, `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_SENDER`, `SMTP_STARTTLS=true`, SMTP credentials and strict host allowlists. Confirm the SMS provider is configured for the relevant Indian sender and template requirements before launch. Set Redis and Celery broker endpoints through the secret manager. Configure the admin reverse proxy with `ERP_ADMIN_ORIGIN` and `ERP_ADMIN_SECURE_COOKIE=true`. Apply the proxy settings to the selected production topology. Trust forwarded client addresses only from the authenticated reverse proxy and configure it to replace incoming forwarding headers.

Create dedicated platform runtime, catalogue runtime, migration and provisioning accounts. Keep the provisioning DSN with the dedicated worker. The runtime grants should have access only to their assigned schema. Start with bounded application pools and size the server for the sum across all API and worker processes, including migrations. The provided provisioning grant uses MySQL database privilege patterns and requires `partial_revokes=OFF`. Validate the grant pattern against the target server. Separate infrastructure roles and audit the provisioning account.

Apply platform and catalogue migration jobs before the corresponding release. The tenant worker applies tenant migrations as part of onboarding. The local and Compose launchers also run `python -m app.database.migrate tenant` to bring active tenant databases up to date before the API starts. The command requires the provisioner DSN and a platform connection with registry write access. For a production rollout, start with a backup and a small set of tenant databases, check their revisions and smoke tests, then expand in batches. MySQL DDL can persist through a failed revision, so inspect schema state and migration history before repairing a partially executed DDL revision.

## Backup and restore

Install age and use a permissions-restricted MySQL client configuration. Verify the age recipient public key and store the restore identity separately. [age releases](https://github.com/FiloSottile/age/releases)

```sh
bash scripts/mysql-backup.sh backup.cnf platform_db "$BACKUP_AGE_RECIPIENT" platform.sql.age
bash scripts/mysql-backup.sh backup.cnf medicine_master_db "$BACKUP_AGE_RECIPIENT" catalogue.sql.age
```

The same command accepts a validated tenant database name. Use deployment scheduling to run independent backups and transfer the encrypted files to private object storage with retention and monitoring. Preserve database encryption and token key material in a separate secret backup strategy. Store binary logs where point-in-time recovery is required.

Restore to a pre-created, empty, isolated schema, using an account scoped to that schema.

```sh
bash scripts/mysql-restore.sh restore.cnf erp_restore_trial restore.agekey platform.sql.age
```

Check migration revision, row counts, representative relationships and decrypted credential availability before promoting restored data. Plan how platform registry, tenant snapshots, central references and outstanding outbox work will reconcile across restore points.

## Launch checks

- [ ] Verified live SMS and email delivery, rate limits, abuse monitoring and alerting.
- [ ] Tested MySQL, Redis and service transport security and secret rotation.
- [ ] Verified administrator MFA setup, recovery and revocation.
- [ ] Validated tenant isolation with deployed roles, including worker and application grants.
- [ ] Tested encrypted off-site storage and independent tenant restore.
- [ ] Validated performance under production-like data volume and concurrency.
- [ ] Completed native Android and iOS device testing and signing.
- [ ] Completed applicable Indian legal, pharmacy, privacy and tax review for the business workflows planned for launch.
