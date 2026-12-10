"""Step 2 (variant-based migration check, user plan 2026-11-26): pick samples per variant.

Rule (docs/matriks-variasi-migrasi.md): every value of every variant dimension is covered by
2 records per system; values that exist only in one system ("system-only" dimensions) by 3.
One record may cover many values (greedy set cover, deterministic).
Input: data/extracts/*.json, rh22-cek-invoice-migrasi.csv (local extracts, no network).
Output: data/extracts/step2-sampel.csv (+ printed summary). Run: python3 -I scripts/step2_pick_samples.py
"""
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

D = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data" / "extracts")
CUTOFF = datetime(2026, 11, 2, 23, 59)  # export legacy for migration (user, see discovery-report)


def rd(n):
    return json.loads((D / n).read_text())


def dt(s):
    s = (s or "").strip()
    for f in ("%d/%m/%Y %H:%M", "%d/%m/%Y", "%Y-%m-%dT%H:%M:%S.%fZ", "%Y-%m-%d"):
        try:
            return datetime.strptime(s[:26] if "T" in s else s, f)
        except ValueError:
            pass
    return None


def bucket(n, edges):
    n = int(n or 0)
    for lab, lo, hi in edges:
        if lo <= n <= hi:
            return lab
    return str(n)


def greedy(cands, need, mandatory=()):
    """cands: list of (rec, {dim: value}); need: {dim: k} or {(dim,val): k} via callable."""
    want = Counter()
    for _, dims in cands:
        for d, v in dims.items():
            if v is not None:
                want[(d, v)] = need(d)
    avail = Counter((d, v) for _, dims in cands for d, v in dims.items() if v is not None)
    for key in want:
        want[key] = min(want[key], avail[key])
    picked, used = [], set()

    def take(i):
        rec, dims = cands[i]
        used.add(i)
        cov = [f"{d}={v}" for d, v in dims.items() if v is not None and want[(d, v)] > 0]
        for d, v in dims.items():
            if v is not None and want[(d, v)] > 0:
                want[(d, v)] -= 1
        picked.append((rec, dims, cov))

    for i, (rec, _) in enumerate(cands):
        if rec.get("_mandatory"):
            take(i)
    while sum(want.values()) > 0:
        best, score = None, 0
        for i, (rec, dims) in enumerate(cands):
            if i in used:
                continue
            sc = sum(1 for d, v in dims.items() if v is not None and want[(d, v)] > 0)
            # rarer values first: weight by inverse availability
            w = sum(1 / avail[(d, v)] for d, v in dims.items() if v is not None and want[(d, v)] > 0)
            if (sc, w) > score if isinstance(score, tuple) else sc > 0:
                best, score = i, (sc, w)
        if best is None:
            break
        take(best)
    return picked


ROWS = []


def emit(menu, sysname, picked, key):
    for rec, dims, cov in picked:
        ROWS.append({"menu": menu, "sys": sysname, **key(rec), "variasi_diwakili": "; ".join(cov) or "(wajib)",
                     "catatan": rec.get("_note", "")})


# ---------------------------------------------------------------- Order
v2o = rd("v2-orders.json")
v2o_by = {(o["legacySource"], str(o["legacyId"])): o for o in v2o}
COMMON = {"status", "sumber", "biaya", "tahun", "tipe", "di_v2"}

# Darat
cands = []
for r in rd("legacy-darat-order.json"):
    t = dt(r["tanggal_order"])
    if t and t > CUTOFF:
        continue
    o = v2o_by.get(("DARAT", str(r["decryptedID"])))
    tipe = {("Multipickup", "Multidrop"): "MULTIPOINT"}.get((r["rute_asal"], r["rute_tujuan"])) or (
        "MULTIPICKUP" if r["rute_asal"] == "Multipickup" else "MULTIDROP" if r["rute_tujuan"] == "Multidrop" else "NORMAL")
    rec = {"legacyNo": r["nomor_order"], "legacyId": r["decryptedID"], "v2Code": o["orderCode"] if o else "", "v2Id": o["id"] if o else ""}
    if not o:
        rec["_mandatory"] = True
        rec["_note"] = "TIDAK ADA DI V2 (cek 'hilang')"
    if int(r["jumlah_order"] or 0) >= 1000 and o and not getattr(sys, "_max_armada_taken", False):
        sys._max_armada_taken = True
        rec["_mandatory"] = True
        rec["_note"] = f"jumlah armada {r['jumlah_order']} (nilai ekstrem)"
    if tipe == "MULTIPOINT":
        rec["_mandatory"] = True
        rec["_note"] = "MULTIPOINT (wajib, satu-satunya)"
    dims = {"tipe": tipe, "asal": ("custom" if o and not o.get("noLelang") else "lelang") if o else None,
            "status": r["status_order"], "sumber": "API" if r["dari_api"] == "YES" else "manual",
            "armada": bucket(r["jumlah_order"], [("1", 1, 1), ("2-3", 2, 3), ("4-10", 4, 10), (">10 (tidak wajar)", 11, 10**9)]),
            "biaya": "ada" if r["biaya"] != "0" else "tidak", "estimasi": r["jenis_estimasi"] or "kosong",
            "tahun": str(t.year) if t else None}
    cands.append((rec, dims))
need = lambda d: 2 if d in COMMON else 3
emit("Order", "DARAT", greedy(cands, need), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

# Laut
cands = []
for r in rd("legacy-laut-order.json"):
    t = dt(r["Tgl_Buat_Order"])
    if t and t > CUTOFF:
        continue
    o = v2o_by.get(("LAUT", str(r["ID"])))
    parts = re.findall(r"(\d+)\s*x\s*(\d+)\s*([A-Z]+)", r.get("Jumlah_Order") or "")
    units = sum(int(p[0]) for p in parts)
    rec = {"legacyNo": r["ID_Order"], "legacyId": r["ID"], "v2Code": o["orderCode"] if o else "", "v2Id": o["id"] if o else ""}
    if not o:
        rec["_mandatory"] = True
        rec["_note"] = "TIDAK ADA DI V2 (cek 'hilang')"
    dims = {"tipe": o["tipePengiriman"] if o else None, "jadwal": r["tipe_jadwal"],
            "kontainer": parts[0][2] if parts else None, "ukuran": parts[0][1] if parts else None,
            "unit": "1" if units == 1 else ">=2" if units else None,
            "status": r["status_order"], "sumber": "API" if r["dari_api"] == "YES" else "manual",
            "biaya": "ada" if r["biaya"] != "0" else "tidak", "rating": r["Rating"], "tahun": str(t.year) if t else None}
    cands.append((rec, dims))
emit("Order", "LAUT", greedy(cands, need), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

# ---------------------------------------------------------------- Lelang
v2l = rd("v2-lelang.json")
v2l_by = {(l["legacySource"], str(l["legacyId"])): l for l in v2l if l.get("legacyId")}
LCOMMON = {"tipe", "status_v2", "jml_order", "nego", "tahun", "di_v2"}
needL = lambda d: 2 if d in LCOMMON else 3


def lel_rec(no, lid, l, note=""):
    return {"legacyNo": no, "legacyId": lid, "v2Code": l["noLelang"] if l else "", "v2Id": l["id"] if l else "", "_note": note}


cands = []
for r in rd("legacy-darat-lelang.json"):
    t = dt(r["tanggal_buka"])
    if t and t > CUTOFF:
        continue
    l = v2l_by.get(("DARAT", str(r["ID"])))
    rec = lel_rec(r.get("nomor_lelang", ""), r["ID"], l, "" if l else "TIDAK ADA DI V2 (temuan lama: 565 lelang custom)")
    if not r.get("nomor_lelang"):
        rec["_mandatory"] = True
        rec["_note"] = (rec["_note"] + "; " if rec["_note"] else "") + "nomor lelang kosong di legacy (satu-satunya)"
    dims = {"di_v2": "ya" if l else "tidak", "tipe": l["tipePengiriman"] if l else None, "status_v2": l["status"] if l else None,
            "penanda": "hijau" if r["lelang_hijau"] else "batal" if r["batal_ungu"] else "normal",
            "jml_order": bucket(l["jumlahOrder"], [("0", 0, 0), ("1", 1, 1), (">=2", 2, 999)]) if l else None,
            "nego": "ya" if l and l["prosesNego"] else None, "tahun": str(t.year) if t else None}
    cands.append((rec, dims))
emit("Lelang", "DARAT", greedy(cands, needL), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

cands = []
for r in rd("legacy-laut-lelang.json"):
    t = dt(r.get("Created") or r["tanggal_buka"])
    if t and t > CUTOFF:
        continue
    l = v2l_by.get(("LAUT", str(r["ID"])))
    rec = lel_rec(r["nomerlelang"], r["ID"], l, "" if l else "TIDAK ADA DI V2")
    if not l:
        rec["_mandatory"] = True
    dims = {"di_v2": "ya" if l else "tidak", "tipe": l["tipePengiriman"] if l else None, "status_v2": l["status"] if l else None,
            "penawaran": "0" if str(r["harga_data"]) == "0" else ">=1", "riwayat": "ya" if r["historyExists"] else None,
            "request_harga": "ya" if int(r["jumlah_request"] or 0) > 0 else None,
            "lelang_ulang": "ya" if l and l["pernahLelangUlang"] else None, "request_jadwal": "ya" if l and l["requestJadwal"] else None,
            "jml_order": bucket(l["jumlahOrder"], [("0", 0, 0), ("1", 1, 1), (">=2", 2, 999)]) if l else None,
            "nego": "ya" if l and l["prosesNego"] else None, "tahun": str(t.year) if t else None}
    cands.append((rec, dims))
emit("Lelang", "LAUT", greedy(cands, needL), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

# V2-only drafts (no legacy pair): 2 per system
for src, pre in (("DARAT", "tmp:"), ("LAUT", "td:")):
    drafts = [l for l in v2l if l["legacySource"] == src and l["status"] == "DRAF"][:2]
    for l in drafts:
        ROWS.append({"menu": "Lelang", "sys": src, "legacyNo": l.get("legacyNo") or "", "legacyId": l.get("legacyId") or "", "v2Code": l["noLelang"] or "",
                     "v2Id": l["id"], "variasi_diwakili": "status_v2=DRAF (hanya di V2)", "catatan": f"Draf V2 tanpa pasangan legacy (id {pre}…, temuan lama)"})

# ---------------------------------------------------------------- Penugasan
v2p = rd("v2-penugasan.json")
ocode = {o["orderCode"]: o for o in v2o}
for src, prefix in (("DARAT", "ORDD"), ("LAUT", "ORDL")):
    cands = []
    for p in v2p:
        if not p["orderCode"].startswith(prefix):
            continue
        o = ocode.get(p["orderCode"], {})
        rec = {"legacyNo": o.get("legacyNo", ""), "legacyId": o.get("legacyId", ""), "v2Code": p["orderCode"], "v2Id": p["id"]}
        if p["orderCode"] == "ORDD00002238" and not any(r.get("_mandatory") for r, _ in cands):
            rec["_mandatory"] = True
            rec["_note"] = "Contoh foto tracking legacy (penugasan legacy 1500), kandidat S1-5"
        dims = {"status": p["status"], "tipe": o.get("tipePengiriman"), "order_status": o.get("status")}
        cands.append((rec, dims))
    emit("Penugasan", src, greedy(cands, lambda d: 2 if d != "order_status" else 1), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

# ---------------------------------------------------------------- Invoice
with open(D / "rh22-cek-invoice-migrasi.csv", newline="") as f:
    inv = list(csv.DictReader(f))
v2i = {i["nomorInvoice"]: i for i in rd("v2-invoices.json")}
for src in ("DARAT", "LAUT"):
    cands = []
    for r in inv:
        if r["sys"] != src:
            continue
        rec = {"legacyNo": r["legacyNo"], "legacyId": r["nomorInvoice"], "v2Code": r["orderCode"], "v2Id": (v2i.get(r["nomorInvoice"]) or {}).get("id", "")}
        f = lambda x: float(x) if x not in ("", None) else 0.0
        pajak = ("PPN+PPh" if f(r["legPPN"]) > 0 and f(r["legPPh"]) > 0 else "PPN" if f(r["legPPN"]) > 0 else "PPh" if f(r["legPPh"]) > 0 else "tanpa") if r["legDPP"] else None
        dims = {"rumus": r["rumusLegacy"] or None, "pajak": pajak, "pdf": (r["pdfStatus"] or "").split(" (")[0] or None,
                "tahun": (r["tglInvoice"] or "")[:4] or None, "diskon": "ada" if f(r["legDiskon"]) > 0 else None}
        cands.append((rec, dims))
    emit("Invoice", src, greedy(cands, lambda d: 2), lambda r: {k: r.get(k, "") for k in ("legacyNo", "legacyId", "v2Code", "v2Id")})

# ---------------------------------------------------------------- output
out = D / "step2-sampel.csv"
with open(out, "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=["no", "menu", "sys", "legacyNo", "legacyId", "v2Code", "v2Id", "variasi_diwakili", "catatan"])
    w.writeheader()
    for i, r in enumerate(ROWS, 1):
        w.writerow({"no": i, **r})
cnt = Counter((r["menu"], r["sys"]) for r in ROWS)
for k, v in sorted(cnt.items()):
    print(f"{k[0]:10s} {k[1]:6s} {v}")
print("TOTAL", len(ROWS), "->", out)
