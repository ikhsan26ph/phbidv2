import json,re,subprocess,sys,os
DIR='/tmp/qa-probe/leg-inv'
def num(s): return float(s.replace('.','').replace(',','.'))
def pct(s): return float(s.replace(',','.'))
def parse(f):
    t=subprocess.run(['pdftotext','-layout',f,'-'],capture_output=True,text=True).stdout
    g=lambda rx: (re.search(rx,t,re.I|re.M) or [None,None])
    r={'file':os.path.basename(f),'chars':len(t.strip())}
    m=re.search(r'^\s*No\s*:\s*(.+?)\s*$',t,re.M); r['no']=m.group(1).strip() if m else None
    m=re.search(r'ORDER ID\s+([0-9]{8}-[0-9]{5})',t); r['orderId']=m.group(1) if m else None
    def amt(label):
        m=re.search(label+r'[^\n]*?(-?)\s*Rp\.?\s*([0-9.]+(?:,[0-9]+)?)',t,re.I)
        return (-1 if m.group(1) else 1)*num(m.group(2)) if m else None
    m=re.search(r'^\s*(HARGA PENGIRIMAN|BIAYA TAMBAHAN|HARGA)\b',t,re.M); r['jenis']=m.group(1) if m else None
    lines=[l for l in t.splitlines() if re.search(r'Diskon|PP[nNhH]\b',l)]; r['urutan']=' > '.join(re.sub(r'\s.*','',l.strip()) for l in lines)
    r['total']=amt(r'\bTotal(?!\s*Harga)(?<!Grand Total)')
    m=re.search(r'^(?!.*Grand).*?\bTotal\s+(-?)\s*Rp\.?\s*([0-9.]+)',t,re.M|re.I); r['total']=num(m.group(2)) if m else None
    m=re.search(r'Diskon[^\n]*?Rp\.?\s*([0-9.]+)',t,re.I); r['diskon']=num(m.group(1)) if m else 0.0
    m=re.search(r'\bPPn\b\s*(?:\(([0-9.,]+)\s*%\))?[^\n]*?Rp\.?\s*([0-9.]+(?:,\d+)?)',t,re.I); r['ppnPct'],r['ppn']=((pct(m.group(1)) if m.group(1) else None),num(m.group(2))) if m else (0.0,0.0)
    m=re.search(r'\bPPh\b\s*(?:23)?\s*(?:\(([0-9.,]+)\s*%\))?[^\n]*?(-?)\s*Rp\.?\s*([0-9.]+(?:,\d+)?)',t,re.I); r['pphPct'],r['pphSign'],r['pph']=((pct(m.group(1)) if m.group(1) else None),m.group(2),num(m.group(3))) if m else (0.0,'',0.0)
    m=re.search(r'Grand Total[^\n]*?Rp\.?\s*([0-9.]+(?:,\d+)?)',t,re.I); r['grand']=num(m.group(1)) if m else None
    return r,t
if __name__=='__main__':
    for f in sys.argv[1:]:
        r,_=parse(f); print(r)
