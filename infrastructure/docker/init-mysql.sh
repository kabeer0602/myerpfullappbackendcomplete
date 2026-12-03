#!/bin/sh
set -eu
for candidate in "$PLATFORM_DB_PASSWORD" "$CATALOGUE_DB_PASSWORD" "$PROVISIONER_DB_PASSWORD" "$MIGRATOR_DB_PASSWORD"; do
  case "$candidate" in
    ''|*[!A-Za-z0-9_-]*) echo "Use nonempty URL-safe database passwords" >&2; exit 1 ;;
  esac
done
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -u root <<SQL
CREATE DATABASE platform_db CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE medicine_master_db CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'erp_platform'@'%' IDENTIFIED BY '$PLATFORM_DB_PASSWORD';
CREATE USER 'erp_catalogue'@'%' IDENTIFIED BY '$CATALOGUE_DB_PASSWORD';
CREATE USER 'erp_provisioner'@'%' IDENTIFIED BY '$PROVISIONER_DB_PASSWORD';
CREATE USER 'erp_migrator'@'%' IDENTIFIED BY '$MIGRATOR_DB_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE ON platform\_db.* TO 'erp_platform'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON medicine\_master\_db.* TO 'erp_catalogue'@'%';
GRANT ALL PRIVILEGES ON platform\_db.* TO 'erp_migrator'@'%';
GRANT ALL PRIVILEGES ON medicine\_master\_db.* TO 'erp_migrator'@'%';
GRANT CREATE USER ON *.* TO 'erp_provisioner'@'%';
GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE
  ON \`medical\_tenant\_%\`.* TO 'erp_provisioner'@'%' WITH GRANT OPTION;
SQL
