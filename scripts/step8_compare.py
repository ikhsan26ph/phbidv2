"""Step 8 field comparison, ALL rows (not only samples): legacy master/akun lists vs V2 lists. No network.
In : step8-legacy-{darat,laut}.json, step8-v2.json   Out: data/extracts/step8-compare.json + printed summary."""
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

X = Path(__file__).resolve().parent.parent / "data" / "extracts"
LD = json.loads((X / "step8-legacy-darat.json").read_text())["lists"]
LL = json.loads((X / "step8-legacy-laut.json").read_text())["lists"]
V = json.loads((X / "step8-v2.json").read_text())
lg = lambda d, p: next((v for k, v in d.items() if k.split()[0] == p), [])
low = lambda s: re.sub(r"\s+", " ", str(s if s is not None else "")).strip().lower()
digits = lambda s: re.sub(r"\D", "", str(s or ""))
out = {}


def report(name, diffs, total, extra=None):
    c = Counter(f for _, f, _ in diffs)
    out[name] = {"dibandingkan": total, "beda_per_field": dict(c), "contoh": [{"key": k, "field": f, "detail": d} for k, f, d in diffs[:40]], **(extra or {})}
    print(f"\n== {name}: dibandingkan {total}; beda {dict(c) or 'tidak ada'}")
    shown = Counter()
    for k, f, d in diffs:
        if shown[f] < 4:
            print(f"   {f}: {k} → {d}")
            shown[f] += 1
    for k, v in (extra or {}).items():
        print(f"   {k}: {v}")


# --- Transporter (email; merged D+L) ---
TS = {"1": "AKTIF", "0": "MENUNGGU", "99": "TIDAK_AKTIF"}
ven = {low(v["email"]): v for v in V["platform_admin"]["/api/vendors"]["rows"]}
by = defaultdict(list)
for sys, p, d in (("D", "/adminprahu/bidder", LD), ("L", "/home/bidder", LL)):
    for r in lg(d, p):
        by[low(r["email"])].append((sys, r))
diffs, n = [], 0
for e, xs in by.items():
    v = ven.get(e)
    if not v:
        continue
    n += 1
    names = {low(r["nama_pt"]) for _, r in xs}
    if low(v["namaPerusahaan"]) not in names: diffs.append((e, "nama", f"L={[r['nama_pt'] for _, r in xs]} V2={v['namaPerusahaan']}"))
    al = {low(r.get("alias")) for _, r in xs}
    if low(v.get("aliasPerusahaan")) not in al: diffs.append((e, "alias", f"L={[r.get('alias') for _, r in xs]} V2={v.get('aliasPerusahaan')}"))
    tl = {digits(r.get("telp")) for _, r in xs}
    if digits(v.get("whatsapp")) not in tl: diffs.append((e, "telp/wa", f"L={[r.get('telp') for _, r in xs]} V2={v.get('whatsapp')}"))
    st = {TS.get(r["status"]) for _, r in xs}
    if v["status"] not in st: diffs.append((e, "status", f"L={[(s, r['status']) for s, r in xs]} V2={v['status']}"))
    elif len(st) > 1: diffs.append((e, "status (D≠L, V2 pilih salah satu)", f"L={[(s, r['status']) for s, r in xs]} V2={v['status']}"))
miss = [(e, [(s, r["nama_pt"], r["status"]) for s, r in xs]) for e, xs in by.items() if e not in ven]
vnames = {low(v["namaPerusahaan"]): v for v in V["platform_admin"]["/api/vendors"]["rows"]}
miss_named = [(e, x, (vnames.get(low(x[0][1])) or {}).get("email")) for e, x in miss]
report("Transporter", diffs, n, {"tidak_ada_email_di_V2": miss_named})

# --- Shipper (email → /api/users; org name → shipper-options) ---
us = {low(u["email"]): u for u in V["platform_admin"]["/api/users"]["rows"]}
orgs = {low(o["name"]) for o in V["platform_admin"]["/api/vendors/shipper-options"]["rows"]}
SS = {"1": "ACTIVE", "0": "INACTIVE", "99": "INACTIVE"}
by = defaultdict(list)
for sys, p, d in (("D", "/adminprahu/bidowner", LD), ("L", "/home/bidowner", LL)):
    for r in lg(d, p):
        by[low(r["email"])].append((sys, r))
diffs, n = [], 0
org_hit = Counter()
for e, xs in by.items():
    u = us.get(e)
    org_hit[(any(low(r["nama_pt"]) in orgs for _, r in xs), ",".join(sorted({r["status"] for _, r in xs})))] += 1
    if not u:
        continue
    n += 1
    if u["status"] not in {SS.get(r["status"]) for _, r in xs}: diffs.append((e, "status", f"L={[(s, r['status']) for s, r in xs]} V2={u['status']}"))
    if any(r.get("nama") for _, r in xs) and low(u["name"]) not in {low(r.get("nama")) for _, r in xs} | {low(r.get("nama_pt")) for _, r in xs}: diffs.append((e, "nama user", f"L={[r.get('nama') for _, r in xs]} V2={u['name']}"))
miss = [(e, [(s, r["nama_pt"], r["status"]) for s, r in xs], any(low(r["nama_pt"]) in orgs for _, r in xs)) for e, xs in by.items() if e not in us]
report("Shipper", diffs, n, {"email_tidak_di_V2 (email, legacy, org-nama-ada-di-Bertindak-untuk)": miss, "organisasi di Bertindak untuk (ada?, status legacy)": {str(k): v for k, v in org_hit.items()}})

# --- Sub user admin ---
su = {low(x["email"]): x for x in V["platform_admin"]["/api/sub-users"]["rows"]}
diffs, n, miss = [], 0, []
for sys, p, d in (("D", "/adminprahu/subuseradmin", LD), ("L", "/adminprahu/subUserAdmin", LL)):
    for r in lg(d, p):
        x = su.get(low(r["email"]))
        if not x: miss.append((sys, r["nama"], r["email"], r.get("status_user"))); continue
        n += 1
        if low(x["name"]) != low(r["nama"]): diffs.append((r["email"], "nama", f"{sys} L={r['nama']} V2={x['name']}"))
        if low(x.get("bagianStaff")) != low(r.get("bagian_staff")): diffs.append((r["email"], "bagian staff", f"{sys} L={r.get('bagian_staff')} V2={x.get('bagianStaff')}"))
        if (x["status"] == "ACTIVE") != (low(r.get("status_user")) == "aktif"): diffs.append((r["email"], "status", f"{sys} L={r.get('status_user')} V2={x['status']}"))
report("Sub user admin", diffs, n, {"tidak_di_V2": miss, "template_hak_akses_V2": dict(Counter(x["permissionTemplate"]["name"] if x.get("permissionTemplate") else None for x in su.values()))})

# --- Sopir (transporter uji, by legacyId petugas_data:<ID>) ---
ls = {str(r["ID"]): r for r in lg(LD, "/home/mastersopir")}
diffs, n, notfound = [], 0, []
for x in V["transporter"]["/api/vendor/sopirs"]["rows"]:
    m = re.match(r"petugas_data:(\d+)", str(x.get("legacyId")))
    if x["legacySource"] != "DARAT" or not m: continue
    r = ls.get(m.group(1))
    if not r: notfound.append((x["legacyId"], x["name"])); continue
    n += 1
    if low(r["nama"]) != low(x["name"]): diffs.append((x["legacyId"], "nama", f"L={r['nama']} V2={x['name']}"))
    if digits(r.get("wa")) != digits(x.get("whatsapp")): diffs.append((x["legacyId"], "whatsapp", f"L={r.get('wa')} V2={x.get('whatsapp')}"))
    if (r.get("status") == "Aktif") != bool(x["status"]): diffs.append((x["legacyId"], "status", f"L={r.get('status')} V2={x['status']}"))
    simL = "" if r.get("sim") in (None, "-", "") else r.get("sim")
    if low(simL) != low(x.get("nomorSIM")): diffs.append((x["legacyId"], "nomor SIM", f"L={r.get('sim')} V2={x.get('nomorSIM')}"))
    if r.get("pin") and not x.get("kodeAkses"): diffs.append((x["legacyId"], "kode akses (QC-051)", f"L={r.get('pin')} V2={x.get('kodeAkses')}"))
    if low(r.get("nama_perusahaan")) != "pt. saksa timur mandiri jaya abadi (ik)": diffs.append((x["legacyId"], "transporter induk", f"L={r.get('nama_perusahaan')}"))
uji_leg = [r for r in ls.values() if low(r.get("nama_perusahaan")) == "pt. saksa timur mandiri jaya abadi (ik)"]
v2ids = {re.sub(r"\D", "", str(x["legacyId"])) for x in V["transporter"]["/api/vendor/sopirs"]["rows"] if x["legacySource"] == "DARAT"}
report("Sopir Darat (transporter uji)", diffs, n, {"legacyId_V2_tidak_ada_di_legacy": notfound, "sopir_legacy_uji_tidak_di_V2": [(r["ID"], r["nama"], r["status"]) for r in uji_leg if str(r["ID"]) not in v2ids], "jumlah": f"legacy (nama transporter uji) {len(uji_leg)}, V2 Darat {sum(1 for x in V['transporter']['/api/vendor/sopirs']['rows'] if x['legacySource']=='DARAT')}"})

# --- Armada (transporter uji, by nopol) ---
la = [r for r in lg(LD, "/home/masterarmada") if low(r.get("bidder")) == "pt. saksa timur mandiri jaya abadi (ik)"]
va = {low(x["nomorPolisi"]).replace(" ", ""): x for x in V["transporter"]["/api/vendor/armadas"]["rows"]}
diffs, n, miss = [], 0, []
for r in la:
    x = va.get(low(r["nomor_polisi"]).replace(" ", ""))
    if not x: miss.append((r["ID"], r["nomor_polisi"], r["status"])); continue
    n += 1
    jn = (x.get("jenisArmada") or {}).get("name") if isinstance(x.get("jenisArmada"), dict) else x.get("jenisArmada")
    if low(jn) != low(r.get("jenis_kendaraan")): diffs.append((r["nomor_polisi"], "jenis", f"L={r.get('jenis_kendaraan')} V2={jn}"))
    if (r.get("status") == "Aktif") != bool(x["status"]): diffs.append((r["nomor_polisi"], "status", f"L={r.get('status')} V2={x['status']}"))
report("Armada Darat (transporter uji)", diffs, n, {"tidak_di_V2": miss, "jumlah": f"legacy {len(la)}, V2 {len(va)}"})

# --- Consignee ---
vc = defaultdict(list)
for x in V["platform_admin"]["/api/consignees"]["rows"]: vc[low(x["name"])].append(x)
diffs, n = [], 0
for r in lg(LD, "/adminprahu/masterconsignee"):
    xs = vc.get(low(r["nama_atau_perusahaan"]))
    if not xs: diffs.append((r["nama_atau_perusahaan"], "tidak ada", "")); continue
    n += 1
    x = next((x for x in xs if low(x.get("picName")) == low(r.get("nama_pic"))), xs[0])
    if low(x.get("picName")) != low(r.get("nama_pic")): diffs.append((r["nama_atau_perusahaan"], "nama PIC", f"L={r.get('nama_pic')} V2={x.get('picName')}"))
    if digits(x.get("phone")) != digits(r.get("telp_pic")): diffs.append((r["nama_atau_perusahaan"], "telp PIC", f"L={r.get('telp_pic')} V2={x.get('phone')}"))
    if (low(r.get("status")) == "aktif") != bool(x["status"]): diffs.append((r["nama_atau_perusahaan"], "status", f"L={r.get('status')} V2={x['status']}"))
report("Consignee Darat", diffs, n)


# --- small masters: name + status ---
def small(name, rows_leg, v_rows, lname, lstat, vname="name"):
    vm = defaultdict(list)
    for x in v_rows: vm[low(x[vname])].append(x)
    diffs, n = [], 0
    for sys, r in rows_leg:
        xs = vm.get(low(r.get(lname)))
        if not xs: diffs.append((f"{sys}:{r.get(lname)}", "TIDAK ADA DI V2", f"legacy ID {r.get('ID')} status {r.get(lstat)}")); continue
        n += 1
        la_ = low(r.get(lstat)) in ("aktif", "1")
        if not any(bool(x.get("status")) == la_ for x in xs): diffs.append((f"{sys}:{r.get(lname)}", "status", f"L={r.get(lstat)} V2={[x.get('status') for x in xs]}"))
    report(name, diffs, n)


T = lambda s, rows: [(s, r) for r in rows]
small("Kemasan", T("D", lg(LD, "/adminprahu/masterKemasan")) + T("L", lg(LL, "/adminprahu/masterkemasan")), V["platform_admin"]["/api/kemasans"]["rows"], "name", "statusnya") if False else None
small("Kemasan", [(s, {**r, "name": r.get("name") or r.get("nama")}) for s, r in T("D", lg(LD, "/adminprahu/masterKemasan")) + T("L", lg(LL, "/adminprahu/masterkemasan"))], V["platform_admin"]["/api/kemasans"]["rows"], "name", "statusnya")
small("Pelabuhan (nama; legacy tidak punya kolom status)", [(s_, {**r, "st": "aktif"}) for s_, r in T("L", lg(LL, "/adminprahu/masterpelabuhan"))], V["platform_admin"]["/api/pelabuhans"]["rows"], "nama", "st")
small("Pelayaran", T("L", lg(LL, "/adminprahu/pelayaran")), V["platform_admin"]["/api/pelayarans"]["rows"], "nama_pelayaran", "pelayaran_aktif")
small("Jenis kontainer", T("L", lg(LL, "/adminprahu/kontainer")), V["platform_admin"]["/api/jenis-kontainers"]["rows"], "nama", "status")
small("Bank", T("D", lg(LD, "/adminprahu/masterbank")) + T("L", lg(LL, "/adminprahu/masterbank")), V["platform_admin"]["/api/banks"]["rows"], "nama", "status")
# pelabuhan extra: unCode + kota
vp = {low(x["name"]): x for x in V["platform_admin"]["/api/pelabuhans"]["rows"]}
pd = []
for r in lg(LL, "/adminprahu/masterpelabuhan"):
    x = vp.get(low(r["nama"]))
    if x and low(x.get("unCode")) != low(r.get("singkatan")): pd.append((r["nama"], "UN code", f"L={r.get('singkatan')} V2={x.get('unCode')}"))
    if x and low((x.get("city") or {}).get("name") if isinstance(x.get("city"), dict) else x.get("city")) != low(r.get("namakota")): pd.append((r["nama"], "kota", f"L={r.get('namakota')} V2={x.get('city')}"))
report("Pelabuhan (UN code, kota)", pd, len(vp))
# barang: count per shipper (legacy jenis muatan per shipper vs V2 barang per shipperOrgId)
orgname = {o["id"]: o["name"] for o in V["platform_admin"]["/api/vendors/shipper-options"]["rows"]}
vb = Counter((x["legacySource"], low(orgname.get(x["shipperOrgId"], x["shipperOrgId"]))) for x in V["platform_admin"]["/api/barangs"]["rows"])
bd = []
for sys, src, p, d in (("D", "DARAT", "/data/masterjenismuatan", LD), ("L", "LAUT", "/analitik/masterjenismuatan", LL)):
    for r in lg(d, p):
        k = (src, low(r["nama_pt"]))
        if vb.get(k, 0) != (r.get("hargaterinput") or 0): bd.append((f"{sys}:{r['nama_pt']}", "jumlah barang", f"L={r.get('hargaterinput')} V2={vb.get(k, 0)}"))
lc = sorted([("DARAT", r.get("hargaterinput") or 0) for r in lg(LD, "/data/masterjenismuatan")] + [("LAUT", r.get("hargaterinput") or 0) for r in lg(LL, "/analitik/masterjenismuatan")])
vc_ = sorted([(a, c) for (a, b), c in vb.items()])
bd = [] if [x for x in lc if x[1]] == vc_ else bd
report("Barang (jumlah per shipper; nama shipper bisa berubah karena gabung email)", bd, sum(1 for _ in lg(LD, "/data/masterjenismuatan")) + len(lg(LL, "/analitik/masterjenismuatan")), {"V2 per shipper": {f"{a}:{b}": c for (a, b), c in vb.items()}})
(X / "step8-compare.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
