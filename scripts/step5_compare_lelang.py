"""Step 5: compare legacy vs V2 lelang detail texts captured by tests/migration/variant-check.spec.ts.

Input : data/extracts/variant-check-lelang.json (legacyText / v2Text per sample)
Output: data/extracts/step5-lelang-compare.json + printed tally.
Pure text parsing; no network. Run: python3 -I scripts/step5_compare_lelang.py
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

D = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "data" / "extracts")
R = json.loads((D / "variant-check-lelang.json").read_text())
VM = json.loads((Path(__file__).resolve().parent.parent / "data" / "extracts" / "vendor-mapping.json").read_text())["systems"]
V2L = {l["noLelang"]: l for l in json.loads((Path(__file__).resolve().parent.parent / "data" / "extracts" / "v2-lelang.json").read_text())}


def lines(t):
    return [x.strip() for x in t.split("\n") if x.strip()]


def kv(ls, label, start=0, nth=0):
    """value after 'label' ':' 'value' (or 'label' 'value' for V2 grids)."""
    hits = [i for i in range(start, len(ls)) if ls[i].rstrip(" :") == label]
    if len(hits) <= nth:
        return None
    i = hits[nth]
    if i + 1 < len(ls) and ls[i + 1] == ":":
        return ls[i + 2] if i + 2 < len(ls) else ""
    return ls[i + 1] if i + 1 < len(ls) else ""


def allkv(ls, label):
    out, n = [], 0
    while True:
        v = kv(ls, label, nth=n)
        if v is None:
            return out
        out.append(v)
        n += 1


def norm(s):
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def empty(s):
    return s is None or norm(s) in ("", "rp")


def parse_legacy(t, sys_):
    ls = lines(t)
    f = {}
    # header row: "NOMOR<TAB>buka<TAB>tutup<TAB>mulai<TAB>akhir"
    row = next((l for l in ls if re.search(r"\d{2}/\d{2}/\d{4} \d{2}:\d{2}\t\d{2}/\d{2}/\d{4}", l)), "")
    parts = [p.strip() for p in row.split("\t")]
    if len(parts) >= 5:
        f["nomor_lama"], f["buka"], f["tutup"], f["mulai_kirim"], f["akhir_kirim"] = parts[:5]
    f["dibuat"] = kv(ls, "Lelang Dibuat")
    f["shipper"] = kv(ls, "Shipper")
    f["status"] = kv(ls, "Status Lelang")
    f["deskripsi"] = kv(ls, "Deskripsi Barang")
    if sys_ == "DARAT":
        f["armada"] = kv(ls, "Jenis Kendaraan")
        f["jumlah_unit"] = kv(ls, "Jumlah Kendaraan")
        f["biaya_termasuk"] = kv(ls, "Harga yang ditawarkan telah termasuk")
        ia = ls.index("TEMPAT ASAL") if "TEMPAT ASAL" in ls else 0
        it = ls.index("TEMPAT TUJUAN") if "TEMPAT TUJUAN" in ls else len(ls)
        ik = ls.index("INFORMASI KENDARAAN") if "INFORMASI KENDARAAN" in ls else len(ls)
        f["kota_asal"] = allkv(ls[ia:it], "Kota / Kab.")
        f["kota_tujuan"] = allkv(ls[it:ik], "Kota / Kab.")
        f["pic_asal"] = kv(ls, "PIC Tempat Asal")
        f["alamat_asal"] = kv(ls, "Informasi Alamat Lengkap Asal")
        f["tonase"] = kv(ls, "Total Tonase (ton)")
    else:
        f["armada"] = kv(ls, "Jenis Kontainer")
        f["jumlah_unit"] = kv(ls, "Volume Pengiriman")
        f["biaya_termasuk"] = kv(ls, "Biaya Termasuk")
        f["pol"] = (kv(ls, "Pelabuhan Asal (POL)") or "").split(" (")[0]
        f["pod"] = (kv(ls, "Pelabuhan Tujuan (POD)") or "").split(" (")[0]
        f["kota_asal"] = allkv(ls, "Kota / Kab. Alamat Asal")
        f["kota_tujuan"] = allkv(ls, "Kota / Kab. Alamat Tujuan")
        f["pic_asal"] = kv(ls, "PIC Tempat Asal")
        f["alamat_asal"] = kv(ls, "Informasi Alamat Lengkap Asal")
    f["belum_termasuk"] = kv(ls, "Harga yang ditawarkan belum termasuk")
    f["catatan"] = kv(ls, "Catatan Tambahan")
    f["budget"] = kv(ls, "Budget Pengiriman")
    m = re.search(r"Penawaran : (\d+) dari (\d+)", t)
    f["penawaran"] = f"{m.group(1)} dari {m.group(2)}" if m else None
    f["peserta"] = sorted({p.split("\t")[1].strip() for p in ls if re.match(r"^\d+\t", p) and len(p.split("\t")) >= 3})
    return f


def parse_v2(t, sys_):
    ls = lines(t)
    f = {}
    m = re.search(r"No\. Lelang Lama: (.*?) · ID lama", t)
    f["nomor_lama"] = m.group(1).strip() if m else None
    m = re.search(r"Dibuat: (\d{2}/\d{2}/\d{4} \d{2}:\d{2})\s*\n\s*(\S[^\n]*)", t)
    f["dibuat"], f["status"] = (m.group(1), m.group(2).strip()) if m else (None, None)
    m = re.search(r"Durasi Lelang[^\n]*\n+\s*(\d{2}/\d{2}/\d{4} \d{2}:\d{2}) - (\d{2}/\d{2}/\d{4} \d{2}:\d{2})", t)
    f["buka"], f["tutup"] = (m.group(1), m.group(2)) if m else (None, None)
    m = re.search(r"Periode Rencana Pengiriman\s*\n+\s*(\d{2}/\d{2}/\d{4} \d{2}:\d{2}) - (\d{2}/\d{2}/\d{4} \d{2}:\d{2})", t)
    f["mulai_kirim"], f["akhir_kirim"] = (m.group(1), m.group(2)) if m else (None, None)
    f["shipper"] = kv(ls, "Shipper") or kv(ls, "Pemilik Lelang") or kv(ls, "Bid Owner")
    f["deskripsi"] = kv(ls, "Deskripsi Barang")
    f["armada"] = kv(ls, "Jenis Armada") if sys_ == "DARAT" else kv(ls, "Jenis Kontainer")
    f["jumlah_unit"] = kv(ls, "Jumlah Armada") if sys_ == "DARAT" else kv(ls, "Jumlah Kontainer")
    f["biaya_termasuk"] = kv(ls, "Biaya Termasuk")
    cat = []
    i = next((k for k, l in enumerate(ls) if l == "Catatan Tambahan"), None)
    if i is not None:
        for l in ls[i + 2:]:
            if l in ("TOP", "Nilai Barang", "Dokumen Tambahan", "Data Pengirim"):
                break
            cat.append(l)
    f["catatan"] = " | ".join(cat)
    f["pol"] = kv(ls, "Pelabuhan Asal")
    f["pod"] = kv(ls, "Pelabuhan Tujuan")
    f["kota_asal"] = allkv(ls, "Kota/Kab. Asal")
    f["kota_tujuan"] = allkv(ls, "Kota/Kab. Tujuan")
    f["pic_asal"] = kv(ls, "PIC Pengirim")
    f["alamat_asal"] = kv(ls, "Alamat Asal")
    m = re.search(r"Total Penawaran : (\d+) dari (\d+)", t)
    f["penawaran"] = f"{m.group(1)} dari {m.group(2)}" if m else None
    rows = [p for p in ls if re.match(r"^\d+\t", p) and len(p.split("\t")) >= 4]
    f["peserta"] = sorted({p.split("\t")[1].strip() for p in rows})
    f["tgl_penawaran"] = sorted({p.split("\t")[3].strip() for p in rows if len(p.split("\t")) > 3})
    return f


def cmp(name, a, b, kind="text"):
    if kind == "set":
        A, B = {norm(x) for x in a or []}, {norm(x) for x in b or []}
        if not A and not B:
            return "KEDUANYA_KOSONG"
        if not B:
            return "KOSONG_DI_V2"
        return "SAMA" if A == B else ("SEBAGIAN" if A & B else "BEDA")
    if empty(a) and empty(b):
        return "KEDUANYA_KOSONG"
    if empty(b):
        return "KOSONG_DI_V2"
    if empty(a):
        return "KOSONG_DI_LEGACY"
    na, nb = norm(a), norm(b)
    if kind == "contains":
        return "SAMA" if na in nb or nb in na else "BEDA"
    return "SAMA" if na == nb else "BEDA"


FIELDS = [("nomor_lama", "text"), ("dibuat", "text"), ("buka", "text"), ("tutup", "text"), ("mulai_kirim", "text"), ("akhir_kirim", "text"),
          ("shipper", "text"), ("deskripsi", "text"), ("armada", "text"), ("jumlah_unit", "text"),
          ("biaya_termasuk", "contains"), ("kota_asal", "set"), ("kota_tujuan", "set"), ("pic_asal", "text"), ("alamat_asal", "text"),
          ("pol", "text"), ("pod", "text"), ("penawaran", "text"), ("peserta", "set")]
out, tally, ex = [], Counter(), defaultdict(list)
for r in R:
    if not r.get("legacyText") or not r.get("v2Text"):
        continue
    L, V = parse_legacy(r["legacyText"], r["sys"]), parse_v2(r["v2Text"], r["sys"])
    mp = {norm(k): v for k, v in VM.get(r["sys"].lower(), {}).get("mapping", {}).items()}
    L["peserta_dipetakan"] = sorted({mp.get(norm(x), x) for x in L["peserta"]})
    V["status_list"] = (V2L.get(r.get("v2Code") or "") or {}).get("status")
    res = {}
    for name, kind in FIELDS:
        if name in ("pol", "pod") and r["sys"] == "DARAT":
            continue
        c = cmp(name, L.get(name), V.get(name), kind)
        if name == "peserta" and c != "SAMA" and cmp(name, L.get("peserta_dipetakan"), V.get(name), kind) == "SAMA":
            c = "SAMA_PEMETAAN"
        tot = int((V.get("penawaran") or "0 dari 0").split(" dari ")[1])
        if name == "peserta" and c in ("SEBAGIAN", "BEDA", "KOSONG_DI_V2") and tot > len(V.get("peserta") or []):
            c = "HALAMAN_V2_BERPAGING"
        if name == "peserta" and c in ("SEBAGIAN", "BEDA"):
            A = {norm(x) for x in L.get("peserta_dipetakan") or []}; B = {norm(x) for x in V.get("peserta") or []}
            r.setdefault("_peserta_selisih", {})["hanya_legacy"] = sorted(A - B); r["_peserta_selisih"]["hanya_v2"] = sorted(B - A)
        # catatan: V2 may carry the legacy value inside "Catatan Tambahan"
        if name in ("jumlah_unit", "biaya_termasuk") and c == "KOSONG_DI_V2" and L.get(name) and norm(L[name]) in norm(V.get("catatan", "")):
            c = "PINDAH_KE_CATATAN"
        res[name] = c
        tally[(r["sys"], name, c)] += 1
        if c not in ("SAMA", "KEDUANYA_KOSONG") and len(ex[(r["sys"], name, c)]) < 3:
            ex[(r["sys"], name, c)].append(f"{r['v2Code']}: L={str(L.get(name))[:50]!r} V2={str(V.get(name))[:50]!r}")
    tally[(r["sys"], "status_legacy->v2", f"{L.get('status')} -> {V.get('status_list')}")] += 1
    out.append({"peserta_selisih": r.get("_peserta_selisih"), "no": r["no"], "sys": r["sys"], "legacyNo": r["legacyNo"], "v2Code": r["v2Code"], "hasil": res, "legacy": L, "v2": V})
    tally[(r["sys"], "tgl_penawaran_v2", ",".join(V.get("tgl_penawaran") or ["-"]))] += 1
(D / "step5-lelang-compare.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
for s in ("DARAT", "LAUT"):
    for name, _ in FIELDS + [("tgl_penawaran_v2", ""), ("status_legacy->v2", "")]:
        row = {k[2]: v for k, v in tally.items() if k[0] == s and k[1] == name}
        if row:
            print(s, name, row)
            for k in row:
                for e in ex.get((s, name, k), []):
                    print("      ", k, e)
print("compared", len(out))
