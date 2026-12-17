# Sample import files

Synthetic data for testing bulk uploads — **not real customers**. Phone numbers are placeholders.

| File | Upload in | What it demonstrates |
|------|-----------|----------------------|
| `main-data-sample.csv` | Main Data → Bulk upload | 5 rows → 3 customers, 5 invoices, 3 issues. The first customer appears three times with three phone formats (`017…`, `+88017…`, `88017…`) and is created **once**. The Chittagong row is normalised to *Chattogram* and the division is derived. |
| `legacy-sheet-sample.csv` | Main Data → Bulk upload | A Google Sheets export with title rows above the header and legacy header names (`QN`, `Delivery Charge`, `Adv`). Shows a preserved legacy Customer ID, a validation error and an ID/phone **conflict**. Upload `main-data-sample.csv` first so the conflict row has a customer to collide with. |
| `customers-sample.csv` | Customers → Bulk upload | Two new customer profiles. |
| `sales-sample.csv` | Sales → Bulk upload | Two invoices for the customers above (upload `customers-sample.csv` first). |
| `issues-sample.csv` | Issues → Bulk upload | One issue linked by invoice, one linked by phone only. |

Upload any file a second time in **Skip existing** mode: every row is skipped and no duplicates are created.

## Large files

`node samples/generate-large-sample.cjs 30000` writes a synthetic 30,000-row Main Data file (about 12,300 customers with repeat orders, mixed phone formats and ~15% issues) to `samples/large/` as `.xlsx` and `.csv` for load testing. The folder is git-ignored.
