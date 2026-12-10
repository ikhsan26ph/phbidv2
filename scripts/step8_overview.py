"""Step 8 overview: legacy master/akun lists vs V2 lists (counts + key match). No network.
In : data/extracts/step8-legacy-{darat,laut}.json, step8-v2.json   Out: printed summary + data/extracts/step8-overview.json"""
import json
import re
from pathlib import Path

X = Path(__file__).resolve().parent.parent / "data" / "extracts"
LD = json.loads((X / "step8-legacy-darat.json").read_text())["lists"]
LL = json.loads((X / "step8-legacy-laut.json").read_text())["lists"]
V = json.loads((X / "step8-v2.json").read_text())


def lg(d, page):
    return next((v for k, v in d.items() if k.split()[0] == page), [])


def v2(role, ep):
    return V[role][ep]["rows"]


norm = lambda s: re.sub(r"\s+", " ", str(s or "")).strip().lower()
out = {}


def cmp(name, leg_rows, v_rows, lkey, vkey, note=""):
    lk = {norm(lkey(r)) for _, r in leg_rows if lkey(r)}
    vk = {norm(vkey(r)) for r in v_rows if vkey(r)}
    miss = sorted(lk - vk)
    extra = sorted(vk - lk)
    out[name] = {"legacy": len(leg_rows), "legacy_unik": len(lk), "v2": len(v_rows), "tidak_ada_di_v2": miss, "hanya_v2": extra[:50], "note": note}
    print(f"{name:28} legacy {len(leg_rows):4} (unik {len(lk):4}) | V2 {len(v_rows):4} | tidak di V2 {len(miss):3} | hanya V2 {len(extra):3} {note}")
    if miss: print("      contoh tidak di V2:", miss[:8])


tag = lambda sys, rows: [(sys, r) for r in rows]
users = v2("platform_admin", "/api/users")
roles = {}
for u in users: roles.setdefault(u.get("role"), []).append(u)
print("V2 users per role:", {k: len(v) for k, v in roles.items()})
cmp("Transporter (email)", tag("D", lg(LD, "/adminprahu/bidder")) + tag("L", lg(LL, "/home/bidder")), v2("platform_admin", "/api/vendors"), lambda r: r.get("email"), lambda r: r.get("email"))
cmp("Shipper (email→users)", tag("D", lg(LD, "/adminprahu/bidowner")) + tag("L", lg(LL, "/home/bidowner")), users, lambda r: r.get("email"), lambda r: r.get("email"))
cmp("Shipper (nama PT→org)", tag("D", lg(LD, "/adminprahu/bidowner")) + tag("L", lg(LL, "/home/bidowner")), v2("platform_admin", "/api/vendors/shipper-options"), lambda r: r.get("nama_pt"), lambda r: r.get("name"))
sub = tag("D", lg(LD, "/home/subuser_show?admin=bidowner")) + tag("D", lg(LD, "/home/subuser_show?admin=bidder")) + tag("L", lg(LL, "/home/subuserbidowner")) + tag("L", lg(LL, "/home/subuserbidder"))
cmp("Sub user shipper+transp (email→users)", sub, users, lambda r: r.get("email"), lambda r: r.get("email"))
adm = tag("D", lg(LD, "/adminprahu/subuseradmin")) + tag("L", lg(LL, "/adminprahu/subUserAdmin"))
cmp("Sub user admin (email)", adm, v2("platform_admin", "/api/sub-users"), lambda r: r.get("email"), lambda r: r.get("email"))
cmp("Sub user admin (email→users)", adm, users, lambda r: r.get("email"), lambda r: r.get("email"))
cmp("Sopir Darat (nama, semua transp.)", tag("D", lg(LD, "/home/mastersopir")), v2("transporter", "/api/vendor/sopirs"), lambda r: r.get("nama"), lambda r: r.get("name"), "V2 hanya terlihat per transporter (akun uji)")
cmp("Armada Darat (nopol)", tag("D", lg(LD, "/home/masterarmada")), v2("transporter", "/api/vendor/armadas"), lambda r: (r.get("nomor_polisi") or "").replace(" ", ""), lambda r: (r.get("nomorPolisi") or "").replace(" ", ""), "V2 hanya per transporter")
cmp("Consignee Darat (nama)", tag("D", lg(LD, "/adminprahu/masterconsignee")), v2("platform_admin", "/api/consignees"), lambda r: r.get("nama_atau_perusahaan"), lambda r: r.get("name"))
cmp("Kemasan D+L (nama)", tag("D", lg(LD, "/adminprahu/masterKemasan")) + tag("L", lg(LL, "/adminprahu/masterkemasan")), v2("platform_admin", "/api/kemasans"), lambda r: r.get("name") or r.get("nama"), lambda r: r.get("name"))
cmp("Pelabuhan Laut (nama)", tag("L", lg(LL, "/adminprahu/masterpelabuhan")), v2("platform_admin", "/api/pelabuhans"), lambda r: r.get("nama"), lambda r: r.get("name"))
cmp("Pelayaran Laut (nama)", tag("L", lg(LL, "/adminprahu/pelayaran")), v2("platform_admin", "/api/pelayarans"), lambda r: r.get("nama_pelayaran"), lambda r: r.get("name"))
cmp("Jenis kontainer Laut (nama)", tag("L", lg(LL, "/adminprahu/kontainer")), v2("platform_admin", "/api/jenis-kontainers"), lambda r: r.get("nama"), lambda r: r.get("name"))
cmp("Bank D+L (nama)", tag("D", lg(LD, "/adminprahu/masterbank")) + tag("L", lg(LL, "/adminprahu/masterbank")), v2("platform_admin", "/api/banks"), lambda r: r.get("nama"), lambda r: r.get("name"))
jm = sum(r.get("hargaterinput") or 0 for r in lg(LD, "/data/masterjenismuatan")) + sum(r.get("hargaterinput") or 0 for r in lg(LL, "/analitik/masterjenismuatan"))
print(f"Barang: legacy jenis muatan total D+L = {jm} (D {sum(r.get('hargaterinput') or 0 for r in lg(LD, '/data/masterjenismuatan'))}, L {sum(r.get('hargaterinput') or 0 for r in lg(LL, '/analitik/masterjenismuatan'))}) | V2 barang {len(v2('platform_admin', '/api/barangs'))}")
(X / "step8-overview.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
