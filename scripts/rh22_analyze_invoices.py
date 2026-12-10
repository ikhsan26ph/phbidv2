import json,re,sys,collections,csv
sys.path.insert(0,'/run/media/ikhsan/DATA/Project/phbidv2/scripts'); from rh22_parse_invoice_pdf import parse
D='/tmp/qa-probe/leg-inv'
inv=json.load(open('/tmp/qa-probe/rh22-admin-invoices.json'))
od={k:v['data'] for k,v in json.load(open('/tmp/qa-probe/rh22-orders.json')).items()}
idx={r['orderCode']:r for r in json.load(open(f'{D}/index.json'))}
pdfcache={}
def pdfs(oc):
    r=idx.get(oc)
    if not r: return None
    out=[]
    for p in r['pdfs']:
        if p.get('file'):
            if p['file'] not in pdfcache: pdfcache[p['file']]=parse(p['file'])[0]
            out.append(pdfcache[p['file']])
    return out
strip=lambda s: re.sub(r'\s*\([LD]\d+\)\s*$','',s or '').strip().upper()
near=lambda a,b,tol=2: a is not None and b is not None and abs(a-b)<=tol
rows=[]
for i in inv:
    o=od[i['orderId']]; oc=i['orderCode']; t=float(i['totalHarga'])
    ps=pdfs(oc); rec=dict(nomorInvoice=i['nomorInvoice'],orderCode=oc,legacyNo=o['legacyNo'],sys=o['legacySource'],vendor=o.get('vendorName'),customer=i['namaCustomer'],tglInvoice=i['tanggalInvoice'][:10],v2Total=t,orderPPN=float(o['ppn'] or 0),orderPPh=float(o['pph'] or 0))
    if ps is None: rec['pdfStatus']='belum diperiksa'; rows.append(rec); continue
    cand=[p for p in ps if strip(p['no'])==strip(i['nomorInvoice'])]
    if not ps: rec['pdfStatus']='tidak ada PDF di legacy'
    elif not cand: rec['pdfStatus']='PDF dgn nomor ini tidak ada'
    else:
        p=cand[0]
        own=[c for c in cand if c['orderId'] in (None,o['legacyNo'])]
        rec['nomorDipakaiV2']=sum(1 for j in inv if strip(j['nomorInvoice'])==strip(i['nomorInvoice']))
        if own: p=own[0]; rec['pdfStatus']='PDF cocok' if p['orderId'] else 'PDF cocok (format lama, tanpa ORDER ID)'
        else: rec['pdfStatus']=f"PDF tertimpa order lain ({p['orderId']})"
        rec.update(pdfFile=p['file'],legDPP=p['total'],legDiskon=p['diskon'],legPPNpct=p['ppnPct'],legPPN=p['ppn'],legPPhPct=p['pphPct'],legPPh=p['pph'],legPPhSign=p['pphSign'],legGrand=p['grand'])
        if p['grand'] is None or p['total'] is None: rec['rumusLegacy']='PDF tidak terbaca'
        else:
            base=p['total']-p['diskon']+p['ppn']
            if p['pph']==0: rf='tanpa PPh' if near(p['grand'],base) else 'lain'
            elif near(p['grand'],base-p['pph']): rf='PPh dikurangi'
            elif near(p['grand'],base+p['pph']): rf='PPh DITAMBAH (rumus lama)'
            else: rf='lain'
            rec['rumusLegacy']=rf
            b=p['total']-p['diskon']
            rec['cekPersen']='; '.join(x for x in [
                f"PPN {p['ppnPct']}% ≠ {p['ppn']:.0f}" if p['ppnPct'] and not (near(b*p['ppnPct']/100,p['ppn'],1.5) or near(p['total']*p['ppnPct']/100,p['ppn'],1.5)) else '',
                f"PPh {p['pphPct']}% ≠ {p['pph']:.0f}" if p['pphPct'] and not (near(b*p['pphPct']/100,p['pph'],1.5) or near(p['total']*p['pphPct']/100,p['pph'],1.5)) else ''] if x) or 'OK'
            rec['dasarPajak']='sebelum diskon' if p['diskon'] and p['ppnPct'] and near(p['total']*p['ppnPct']/100,p['ppn'],1.5) else ('setelah diskon' if p['diskon'] else '-')
            rec['jenisPDF']=p['jenis']
            rec['benarMenurut_DPP+PPN-PPh']=round(base-p['pph'],2)
            rec['migrasi']= 'V2 = legacy' if near(t,p['grand']) else f"V2 ≠ legacy (selisih {t-p['grand']:+,.0f})"
    rows.append(rec)
json.dump(rows,open('/tmp/qa-probe/rh22-analysis.json','w'),ensure_ascii=False,indent=1)
C=collections.Counter
print('pdfStatus',C(r['pdfStatus'] for r in rows))
ok=[r for r in rows if 'rumusLegacy' in r and r['pdfStatus'].startswith('PDF cocok')]
print('rumusLegacy (PDF cocok)',C(r['rumusLegacy'] for r in ok))
print('rumus x sys',C((r['sys'],r['rumusLegacy']) for r in ok))
print('migrasi',C(r['migrasi'].split(' (')[0] for r in ok))
print('cekPersen',C(r['cekPersen']=='OK' for r in ok))
