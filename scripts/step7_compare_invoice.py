"""Step 7: compare V2 invoice list values (tests/migration/invoice-check.spec.ts) with legacy values from
data/extracts/rh22-cek-invoice-migrasi.csv (legacy PDF / legacy data, earlier RH-22 check). No network.
Output: data/extracts/step7-invoice-compare.json + printed summary.
"""
import csv
import json
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "data" / "extracts"
F = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "invoice-check.json"
R = json.loads(F.read_text())
LEG = {r["nomorInvoice"]: r for r in csv.DictReader(open(ROOT / "rh22-cek-invoice-migrasi.csv"))}


def wib(iso):
    return (datetime.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S") + timedelta(hours=7)).strftime("%Y-%m-%d") if iso else None


out, tally = [], Counter()
for r in R:
    no = r["legacyId"]
    data = (((r.get("byNo") or {}).get("json") or {}).get("data")) or []
    od = (((r.get("byOrder") or {}).get("json") or {}).get("data")) or []
    hit = next((x for x in data if x["nomorInvoice"] == no), None) or next((x for x in od if x["nomorInvoice"] == no), None)
    rows = (r.get("byNo") or {}).get("rows") or []
    leg = LEG.get(no, {})
    res = {"no": r["no"], "sys": r["sys"], "nomorInvoice": no, "orderCode": r["v2Code"], "variasi": r.get("variasi_diwakili"),
           "list_api": bool(hit), "list_layar": any(no.split(" (")[0] in t for t in rows), "percobaan": (r.get("byNo") or {}).get("attempt"),
           "pageErrors": r.get("pageErrors"), "apiFailures": r.get("apiFailures")}
    if hit:
        v2t = float(hit["totalHarga"] or 0)
        res["v2_total"] = v2t
        res["v2_total_rh22"] = float(leg.get("v2Total") or 0)
        res["legacy_total"] = float(leg.get("legGrand") or 0) if leg.get("legGrand") else None
        res["total_vs_legacy"] = ("-" if res["legacy_total"] is None else ("SAMA" if abs(v2t - res["legacy_total"]) < 1.01 else f"BEDA {v2t - res['legacy_total']:+,.0f}"))
        res["total_stabil_sejak_rh22"] = abs(v2t - res["v2_total_rh22"]) < 0.01
        res["hasil_rh22"] = leg.get("hasil")
        res["alasan_rh22"] = leg.get("alasan")
        res["customer"] = "SAMA" if (hit["namaCustomer"] or "").strip().lower() == (leg.get("customer") or "").strip().lower() else f"BEDA V2={hit['namaCustomer']} L={leg.get('customer')}"
        res["tgl_invoice"] = "SAMA" if wib(hit["tanggalInvoice"]) == leg.get("tglInvoice") else f"BEDA V2={wib(hit['tanggalInvoice'])} L={leg.get('tglInvoice')}"
        res["order"] = "SAMA" if hit["orderCode"] == r["v2Code"] else f"BEDA {hit['orderCode']}"
        res["status"] = hit["status"]
        res["jatuh_tempo"] = wib(hit.get("tanggalJatuhTempo"))
    res["invoice_lain_di_order"] = [f"{x['nomorInvoice']} Rp{float(x['totalHarga'] or 0):,.0f}" for x in od if x["nomorInvoice"] != no]
    res["jenisPDF_legacy"] = leg.get("jenisPDF")
    out.append(res)
    tally[(r["sys"], "list", res["list_api"] and res["list_layar"])] += 1
    if hit:
        tally[(r["sys"], "total", res["total_vs_legacy"].split()[0])] += 1

(ROOT / "step7-invoice-compare.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
for x in out:
    print(json.dumps({k: v for k, v in x.items() if v not in (None, [], {}, "")}, ensure_ascii=False)[:700])
print(dict(tally))
