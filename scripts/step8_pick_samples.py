"""Step 8 sample picker (master + akun). 2 per variant value (rule 2+2, user 26 Nov). Small lists are compared in full instead.
In : step8-legacy-{darat,laut}.json, step8-v2.json   Out: data/extracts/step8-sampel.csv. No network."""
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

X = Path(__file__).resolve().parent.parent / "data" / "extracts"
LD = json.loads((X / "step8-legacy-darat.json").read_text())["lists"]
LL = json.loads((X / "step8-legacy-laut.json").read_text())["lists"]
V = json.loads((X / "step8-v2.json").read_text())
lg = lambda d, p: next((v for k, v in d.items() if k.split()[0] == p), [])
low = lambda s: (s or "").strip().lower()
ST = {"1": "aktif", "0": "nonaktif/menunggu", "99": "ditolak/99"}
rows = []


def add(menu, variasi, sys, legacy_id, key, nama, catatan=""):
    rows.append({"no": len(rows) + 1, "menu": menu, "variasi": variasi, "sys": sys, "legacyId": legacy_id, "kunci": key, "nama": nama, "catatan": catatan})


def accounts(menu, dpage, lpage, v2emails, idkey="ID"):
    by = defaultdict(list)
    for sys, p, d in (("DARAT", dpage, LD), ("LAUT", lpage, LL)):
        for r in lg(d, p):
            by[low(r.get("email"))].append((sys, r))
    groups = defaultdict(list)
    for e, xs in by.items():
        if not e or e not in v2emails:
            continue
        src = "+".join(sorted({s for s, _ in xs}))
        st = ST.get(xs[0][1].get("status"), xs[0][1].get("status"))
        groups[(src, st)].append((e, xs))
    for (src, st), items in sorted(groups.items()):
        for e, xs in sorted(items, key=lambda t: str(t[1][0][1].get(idkey)), reverse=True)[:2]:
            add(menu, f"asal={src}; status legacy={st}" + ("; email sama → 1 akun V2" if "+" in src else ""), src, ";".join(str(r.get(idkey)) for _, r in xs), e, xs[0][1].get("nama_pt"))
    for e, xs in sorted(by.items()):
        if e and e not in v2emails:
            add(menu, "TIDAK DITEMUKAN DI V2 (wajib, cek lagi lewat pencarian)", "+".join(sorted({s for s, _ in xs})), ";".join(str(r.get(idkey)) for _, r in xs), e, xs[0][1].get("nama_pt"), f"status legacy {xs[0][1].get('status')}")


accounts("Transporter", "/adminprahu/bidder", "/home/bidder", {low(v["email"]) for v in V["platform_admin"]["/api/vendors"]["rows"]})
accounts("Shipper", "/adminprahu/bidowner", "/home/bidowner", {low(u["email"]) for u in V["platform_admin"]["/api/users"]["rows"]})
# sub user shipper / transporter: 2 per (sys, jenis)
for sys, d, sp, tp in (("DARAT", LD, "/home/subuser_show?admin=bidowner", "/home/subuser_show?admin=bidder"), ("LAUT", LL, "/home/subuserbidowner", "/home/subuserbidder")):
    for jenis, p in (("shipper", sp), ("transporter", tp)):
        xs = lg(d, p)
        akt = [r for r in xs if low(str(r.get("status_user") or r.get("status"))) in ("aktif", "1")]
        non = [r for r in xs if r not in akt]
        for r in (akt[:1] + non[:1]) if non else akt[:2]:
            add("Sub user", f"sub user {jenis}; status legacy={r.get('status_user') or r.get('status')}", sys, r["ID"], low(r.get("email")), r.get("nama"), r.get("nama_parent") or r.get("NamaBidOwner") or r.get("nama_bidder"))
# sopir & armada: only the test transporter's own data is visible in V2
uji = "pt. saksa timur mandiri jaya abadi (ik)"
sop = [r for r in lg(LD, "/home/mastersopir") if low(r.get("nama_perusahaan")) == uji]
for st in ("Aktif", "Tidak Aktif"):
    for r in [r for r in sop if r.get("status") == st][:2]:
        add("Sopir", f"Darat; status {st}; kode akses {'ada' if r.get('pin') else 'kosong'}", "DARAT", r["ID"], low(r.get("nama")), r.get("nama"), "transporter uji")
for r in [r for r in V["transporter"]["/api/vendor/sopirs"]["rows"] if r["legacySource"] == "LAUT" and "AUTOTEST" not in r["name"]][:2]:
    add("Sopir", "Laut (petugas); dari V2 legacyId", "LAUT", r["legacyId"], low(r["name"]), r["name"], "transporter uji; legacy Laut tidak punya master sopir (petugas APK)")
arm = [r for r in lg(LD, "/home/masterarmada") if low(r.get("bidder")) == uji]
for st in ("Aktif", "Tidak Aktif"):
    for r in [r for r in arm if r.get("status") == st][:2]:
        add("Armada", f"Darat; status {st}; jenis {r.get('jenis_kendaraan')}", "DARAT", r["ID"], (r.get("nomor_polisi") or "").replace(" ", "").lower(), r.get("nomor_polisi"), "transporter uji")
# barang: 2 Darat + 2 Laut, with and without dimension/kemasan
b = V["platform_admin"]["/api/barangs"]["rows"]
for sys in ("DARAT", "LAUT"):
    xs = [r for r in b if r["legacySource"] == sys]
    with_dim = [r for r in xs if (r.get("panjangCm") or 0) and r.get("kemasanId")]
    no_dim = [r for r in xs if not (r.get("panjangCm") or 0)]
    for tag, grp in (("dengan dimensi+kemasan", with_dim), ("tanpa dimensi", no_dim)):
        for r in grp[:2]:
            add("Barang", f"{sys}; {tag}", sys, r["legacyId"], low(r["name"]), r["name"], f"shipperOrgId {r['shipperOrgId']}")
for r in lg(LD, "/adminprahu/masterconsignee")[:2]:
    add("Consignee", "Darat; buka detail", "DARAT", r["ID"], low(r.get("nama_atau_perusahaan")), r.get("nama_atau_perusahaan"), r.get("nama_perusahaan"))
for m in ("Kemasan", "Pelabuhan", "Pelayaran", "Jenis kontainer", "Jenis kendaraan/armada", "Bank", "Sub user admin", "Consignee", "Waktu perjalanan", "Unit"):
    add(m, "BANDING PENUH semua baris (list kecil) + buka halaman", "DARAT+LAUT", "", "", "")
with open(X / "step8-sampel.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)
from collections import Counter
print(Counter(r["menu"] for r in rows))
print(Counter((r["menu"], r["variasi"].split(";")[0]) for r in rows if "TIDAK" in r["variasi"]))
for r in rows: print(r["no"], r["menu"], r["sys"], r["variasi"][:70], "|", (r["nama"] or "")[:35], "|", r["kunci"][:35])
