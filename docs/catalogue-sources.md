# Catalogue sources and publishing

Register the source name, reference and commercial permission reference in the admin workspace. Preserve the source edition, permitted fields and any required attribution. An administrator reviews the product identity against the cited evidence before publication. The ingestion command stages CSV and XLSX rows and creates replay-safe submission IDs from the source, exact file contents and row number.

CSV and XLSX files use a header row. Supported columns are `name`, `brand`, `generic_name`, `composition`, `strength`, `dosage_form`, `manufacturer`, `pack_size`, and `barcode`. Format barcodes as text to preserve leading zeroes. Keep fields unknown when the source omits them. The review interface can enter corrections from evidence. The current publication path requires identity fields for name, composition, strength, dosage form, manufacturer and pack size.

A local product is saved before the worker contacts the catalogue. The worker processes the outbox with a stable submission ID, scores bounded duplicate candidates, and links approved records back to the originating product. A duplicate decision requires a matching identity and resolves to an existing verified master ID. When a different local product already owns that master ID, both local products are preserved and the submission is flagged in the local product view.

## Source access

- CDSCO publishes approval lists. Obtain permission covering any commercial reuse of the intended fields and file edition. [CDSCO approvals](https://cdsco.gov.in/opencms/opencms/en/Approval_new/Approved-New-Drugs/)
- NPPA publishes a price lookup. Confirm authorized integration terms before importing any price or product data. [Pharma Sahi Daam](https://nppa.gov.in/en/pharma_sahi_daam)
- PMBI documents the Janaushadhi programme and its product basket. Confirm the terms for the specific catalogue export before staging it. [PMBI programme](https://janaushadhi.gov.in/about-pmbjb)
- ABDM and manufacturer or distributor feeds require source-specific access and reuse evidence. Add an adapter when the data contract is available.

The repository contains no imported medicines or licensed commercial feeds. The automated tests create synthetic identities inside isolated databases.
