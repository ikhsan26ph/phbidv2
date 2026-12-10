"""Step 6: compare legacy vs V2 penugasan tracking captured by tests/migration/penugasan-check.spec.ts.

Input : data/extracts/penugasan-check.json
Output: data/extracts/step6-penugasan-compare.json + printed summary. No network.
Run: python3 -I scripts/step6_compare_penugasan.py [file]
"""
import json
import re
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "data" / "extracts"
F = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "penugasan-check.json"
R = json.loads(F.read_text())


def wib(iso, fmt="%d/%m/%Y %H:%M"):
    if not iso:
        return None
    d = datetime.strptime(iso[:19], "%Y-%m-%dT%H:%M:%S") + timedelta(hours=7)
    return d.strftime(fmt)


def kv(text, label):
    m = re.search(re.escape(label) + r"\s*\n?\s*:\s*\n?\s*([^\n]*)", text or "")
    return m.group(1).strip() if m else None


out, tally = [], Counter()
for r in R:
    res = {"no": r["no"], "sys": r["sys"], "legacyNo": r["legacyNo"], "v2Code": r["v2Code"],
           "v2_list": (r.get("listV2") or {}).get("found"), "v2_detail_ok": (r.get("v2") or {}).get("ok"),
           "v2_problems": (r.get("v2") or {}).get("problems"), "legacy_note": r.get("legacyNote"), "error": r.get("error")}
    det = ((r.get("v2Detail") or {}).get("data") or {})
    asg = det.get("assignment") or {}
    stops = (r.get("v2Events") or {}).get("data") or []
    v2ev = [(e.get("milestoneLabel"), wib(e.get("occurredAt")), len(e.get("fotos") or [])) for st in stops for e in (st.get("events") or [])]
    res["v2_status"] = asg.get("status")
    res["v2_milestones"] = len(v2ev)
    res["v2_fotos"] = sum(x[2] for x in v2ev) + sum(len(st.get("fotos") or []) for st in stops)
    lt = r.get("legacyText") or ""
    pops = r.get("legacyPopups") or []
    res["legacy_opened"] = bool(lt) and "LIHAT DATA TRACKING" in lt
    res["legacy_fotos"] = sum(len(p["fotos"]) for p in pops)
    if r["sys"] == "DARAT" and res["legacy_opened"]:
        legev = re.findall(r"\n([A-Za-z][A-Za-z ]+?(?: \d+)?) - (\d{2}/\d{2}/\d{4} \d{2}:\d{2})\n", lt)
        kendala = [x for x in legev if x[0].startswith("Kendala")]
        steps = [x for x in legev if not x[0].startswith("Kendala")]
        res["legacy_milestones"] = len(steps)
        res["legacy_kendala"] = len(kendala)
        lt_times = Counter(t for _, t in steps)
        v2_times = Counter(t for _, t, _ in v2ev)
        res["waktu_cocok"] = sum((lt_times & v2_times).values())
        res["waktu_hanya_legacy"] = sorted((lt_times - v2_times).elements())
        res["nopol"] = ("SAMA" if (kv(lt, "No. Polisi") or "").replace(" ", "") == ((asg.get("armada") or {}).get("nomorPolisi") or "").replace(" ", "") else f"BEDA L={kv(lt, 'No. Polisi')} V2={(asg.get('armada') or {}).get('nomorPolisi')}")
        res["sopir"] = ("SAMA" if (kv(lt, "Nama Sopir") or "").lower() == ((asg.get("sopir") or {}).get("name") or "").lower() else f"BEDA L={kv(lt, 'Nama Sopir')} V2={(asg.get('sopir') or {}).get('name')}")
    if r["sys"] == "LAUT" and res["legacy_opened"]:
        legev = re.findall(r"\n([A-Za-z][A-Za-z ]+?\d?)(?: \(\d+/\d+\))? - (\d{2}/\d{2}/\d{4})\n", lt)
        res["legacy_milestones"] = len(legev)
        lmap = {}
        for lab, d in legev:
            lmap.setdefault(lab.strip().lower(), set()).add(d)
        v2d = {"stuffing": {wib(st.get("tanggalStuffing"), "%d/%m/%Y") for st in stops if st.get("tanggalStuffing")},
               "kapal berlayar": {wib(st.get("tanggalBerlayar"), "%d/%m/%Y") for st in stops if st.get("tanggalBerlayar")},
               "kapal sandar": {wib(st.get("tanggalSandar"), "%d/%m/%Y") for st in stops if st.get("tanggalSandar")},
               "rencana dooring": {wib(e.get("occurredAt"), "%d/%m/%Y") for st in stops for e in (st.get("events") or []) if "Dooring" in (e.get("milestoneLabel") or "")}}
        cmpd = {}
        for k, vset in v2d.items():
            lset = set().union(*[v for kk, v in lmap.items() if kk.startswith(k)]) if any(kk.startswith(k) for kk in lmap) else set()
            if lset or vset:
                cmpd[k] = "SAMA" if lset and lset <= vset else ("KOSONG_DI_V2" if lset and not vset else ("HANYA_V2" if not lset else f"BEDA L={sorted(lset)} V2={sorted(vset)}"))
        res["tanggal_tahap"] = cmpd
        lk = {m for p in pops for m in re.findall(r"No\. Kontainer\s*\n?:\s*\n?([A-Z]{4}\d{6,7})", p["text"])}
        vk = {st.get("noKontainer") for st in stops if st.get("noKontainer")} | ({asg.get("nomorKontainer")} if asg.get("nomorKontainer") else set())
        res["kontainer"] = "SAMA" if lk and lk <= vk else ("-" if not lk else f"BEDA L={sorted(lk)} V2={sorted(vk)}")
        res["foto_unit_legacy"] = [kv(p["text"], "Foto Unit") for p in pops if "Foto Unit" in p["text"]]
    res["foto"] = ("SAMA" if res["legacy_fotos"] == res["v2_fotos"] else f"legacy {res['legacy_fotos']} / V2 {res['v2_fotos']}") if res["legacy_opened"] else "legacy tidak terbuka"
    out.append(res)
    tally[(r["sys"], "foto", "SAMA" if res["foto"] == "SAMA" else ("TIDAK_TERBUKA" if res["foto"].startswith("legacy tidak") else "BEDA"))] += 1

(ROOT / "step6-penugasan-compare.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
for x in out:
    print(json.dumps({k: v for k, v in x.items() if v not in (None, [], {})}, ensure_ascii=False)[:600])
print(dict(tally))
