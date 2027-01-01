"""Overlay-MA signals (WB2 / WS2) read on finished Daily candles, all instruments (2027-01-01).
Results: research/overlay_ma_results.txt. What is being tested, and why: research/OVERLAY_MA_STORIES.md.

  python3 research/overlay_ma_study.py fetch   # full Daily history from Yahoo, about 10 minutes
  python3 research/overlay_ma_study.py 1       # buy side, about 2 minutes
  python3 research/overlay_ma_study.py -1      # sell side; returns are signed, + is right for the sell

Lines: W50/W250/W500 and M50 from finished weeks / months, so nothing looks ahead. Weekly trend: Daily closes past
W500, standing 20 candles, cancelled by two closes in a row back. WB2: in a weekly uptrend, a Daily close back above
W50 after closing below it, not within 5 candles of the last one. A line counts as reached within 1%. MB2: a Daily
close back above M50 in the same pullback. Shape: lows within 3% of the lowest, 15 candles apart (crude).
In the sell run the printed labels keep their buy names.
"vs own" = against the instrument's own average day in such a trend; t is clustered by quarter. Forward returns are
capped at +200% / -95% (bad Yahoo prints); the exit figures are NOT capped, so read their medians. The instruments
are today's list, so companies that failed are missing.
"""
import sys,json,os,glob,urllib.parse,warnings
warnings.filterwarnings('ignore')
import numpy as np,pandas as pd
from concurrent.futures import ProcessPoolExecutor
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S=os.environ.get('OVERLAY_CACHE','/tmp/overlay_ma')
ME=pd.offsets.MonthEnd()
def trend(c,a,win=20):
    n=len(c);out=np.zeros(n,int);d=0;pj=None;back=0
    for i in range(n):
        if np.isnan(a[i]) : continue
        s=1 if c[i]>a[i] else -1 if c[i]<a[i] else 0
        if d==0: d=s
        elif pj is not None:
            back=back+1 if s==d else 0
            if back>=2: pj=None
            elif i-pj>=win: d=-d;pj=None
        elif s and s!=d: pj=i;back=0
        out[i]=d
    return out
SG=-1 if sys.argv[1:2]==['-1'] else 1
def one(p):
    t=urllib.parse.unquote(os.path.basename(p)[:-5])
    try:
        r=json.load(open(p))['chart']['result'][0];q=r['indicators']['quote'][0]
        d=pd.DataFrame({k:q[k] for k in('high','low','close')},index=pd.to_datetime(r['timestamp'],unit='s').normalize()).dropna()
        d=d[(d>0).all(axis=1)];d=d[~d.index.duplicated(keep='last')]
        w=d.close.resample('W-FRI').last().dropna();m=d.close.resample(ME).last().dropna()
        if len(w)<510: return t,None
        # a line's value is known only once its week / month is finished
        def L(h,k): x=h.rolling(k).mean();return x.reindex(d.index.union(x.index)).ffill().reindex(d.index).to_numpy()
        w50,w250,w500,m50=L(w,50),L(w,250),L(w,500),L(m,50)
    except Exception as e: return t,str(e)[:80]
    c=d.close.to_numpy()*SG;lo=(d.low if SG>0 else -d.high).to_numpy();n=len(c);w50,w250,w500,m50=[SG*x for x in(w50,w250,w500,m50)];tol=1+SG*.01;T=trend(c,w500);up=(T==1)&(c>w500)
    f={h:np.r_[np.clip(c[h:]/c[:-h]-1,-.95,2)*SG,np.full(h,np.nan)] for h in(20,65,130,260)}
    R=pd.DataFrame({'t':t,'d':d.index,'up':up,**{f'f{h}':f[h] for h in f}})
    R=R.assign(wb2=False,below=0,touch250=False,m50t=False,mb2=False,shape=0,exD=np.nan,exW=np.nan,nD=np.nan,nW=np.nan,worst=np.nan,wb3=False)
    fri=np.r_[np.diff(d.index.to_period('W-FRI').asi8)!=0,False]
    ab=c>w50;nb=0;last=-99;start=None
    rows={}
    for i in range(1,n):
        if np.isnan(w500[i]): continue
        if not ab[i]:
            if nb==0: start=i
            nb+=1
        else:
            if nb>0 and up[i] and i-last>5 and start is not None:
                a=start;last=i;seg=slice(a,i+1)
                e=next((x for x in range(i+1,n) if not ab[x]),None);ew=next((x for x in range(i+1,n) if fri[x] and not ab[x]),None)
                # bottoms within 3% of the lowest, at least 15 candles apart
                l=lo[seg];mn=l.min();k=0;lp=-99
                for z in np.where(l<=mn*(1+SG*.03))[0]:
                    if z-lp>=15: k+=1;lp=z
                    else: lp=z
                mb=np.any((c[a:i+1]>m50[a:i+1])&(np.r_[c[a-1],c[a:i]]<=np.r_[m50[a-1],m50[a:i]]))
                rows[i]=dict(wb2=True,below=nb,touch250=bool(np.any(l<=w250[seg]*tol)),m50t=bool(np.any(l<=m50[seg]*tol)),mb2=bool(mb),shape=k,
                  exD=SG*(c[e]/c[i]-1) if e else np.nan,exW=SG*(c[ew]/c[i]-1) if ew else np.nan,nD=(e-i) if e else np.nan,nW=(ew-i) if ew else np.nan,worst=SG*(lo[i+1:i+261].min()/c[i]-1) if i+1<n else np.nan)
            nb=0
    if rows:
        X=pd.DataFrame.from_dict(rows,orient='index')
        for k in X: R[k]=R[k].astype(object);R.loc[X.index,k]=X[k]
    R['wb3']=up&(lo<=w250*tol)&(c>w250)&(np.r_[np.nan,c[:-1]]>np.r_[np.nan,w250[:-1]])
    R['mtouch']=up&(lo<=m50*tol)
    return t,R[R.up]
def ln(x,name,h):
    y=x.dropna(subset=[f'x{h}'])
    if len(y)<15: return f'{name:36s} n={len(y)}'
    g=y.groupby(y.d.dt.to_period('Q'))[f'x{h}'].agg(['sum','count']);mu=y[f'x{h}'].mean();se=np.sqrt(((g['sum']-mu*g['count'])**2).sum())/len(y)
    return f'{name:36s} n={len(y):6d} raw {100*y[f"f{h}"].mean():6.2f} win {100*(y[f"f{h}"]>0).mean():3.0f}% | vs own {100*mu:6.2f} (t {mu/se:5.2f}) | vs mkt same day {100*y[f"k{h}"].mean():6.2f}'
def fetch():
    import time,urllib.request
    from concurrent.futures import ThreadPoolExecutor
    sys.path.insert(0,ROOT)
    import instruments
    os.makedirs(S+'/y',exist_ok=True)
    def f(t):
        p=f'{S}/y/{urllib.parse.quote(t,safe="")}.json';err=''
        if os.path.exists(p): return None
        for a in range(5):
            try:
                u=f'https://query{1+a%2}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(t)}?period1=-1500000000&period2={int(time.time())}&interval=1d'
                b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read()
                json.loads(b)['chart']['result'][0]['timestamp'];open(p,'wb').write(b);return None
            except Exception as e: err=str(e)[:60];time.sleep(3*(a+1))
        return t+': '+err
    with ThreadPoolExecutor(4) as ex: print('failed',[x for x in ex.map(f,[i['ticker'] for i in instruments.load_instruments()]) if x])
if __name__=='__main__' and sys.argv[1:2]==['fetch']: fetch();sys.exit()
if __name__=='__main__':
    P=sorted(glob.glob(S+'/y/*.json'))
    with ProcessPoolExecutor() as ex: res=list(ex.map(one,P,chunksize=8))
    ok=[r for _,r in res if isinstance(r,pd.DataFrame)];print('files',len(P),'usable',len(ok),'too short',sum(r is None for _,r in res),'err',[(t,r) for t,r in res if isinstance(r,str)][:5])
    A=pd.concat(ok,ignore_index=True)
    for h in(20,65,130,260):
        A[f'x{h}']=A[f'f{h}']-A.groupby('t')[f'f{h}'].transform('mean');A[f'k{h}']=A[f'f{h}']-A.groupby('d')[f'f{h}'].transform('mean')
    B=A[A.wb2.astype(bool)].copy()
    for k in('touch250','m50t','mb2'): B[k]=B[k].astype(bool)
    for k in('below','shape','exD','exW','nD','nW','worst'): B[k]=pd.to_numeric(B[k])
    B.to_pickle(S+f'/B{SG}.pkl');b=B[B.below>=10];both=b.touch250&b.m50t
    G={'WB2 every one':B,'WB2 after 10+ closes below W50':b,' neither line':b[~b.touch250&~b.m50t],' one line':b[b.touch250^b.m50t],' both lines (your double)':b[both],' with MB2':b[b.mb2],' both, single bottom':b[both&(b['shape']==1)],' both, double/triple bottom':b[both&(b['shape']>=2)]}
    for h in(20,65,130,260):
        print(f'\n== {h} days; any uptrend day {100*A[f"f{h}"].mean():.2f}%')
        for k,v in G.items(): print(ln(v,k,h))
        print(ln(A[A.wb3],'WB3 day itself (1%)',h))
    print('\nby period, 130d')
    for a,z in(('1950','2008'),('2008','2016'),('2016','2027')):
        for k in('WB2 after 10+ closes below W50',' both lines (your double)',' with MB2'): v=G[k];print(a,ln(v[(v.d>=a)&(v.d<z)],k,130))
    print('\nexits')
    for k,v in G.items():
        o=[]
        for e,nn in(('exD','nD'),('exW','nW')):
            z=v.dropna(subset=[e]);o.append(f'{e} mean {100*z[e].mean():.2f} med {100*z[e].median():.2f} win {100*(z[e]>0).mean():.0f}% medDays {z[nn].median():.0f} avgDays {z[nn].mean():.0f}')
        print(f'{k:34s} n={len(v)}',' | '.join(o),f'| worst 1y med {100*v.worst.median():.1f}')
    print(B[(B.t=='^NDX')&(B.d>='2022')][['d','below','touch250','m50t','mb2','shape','exD','exW','f130']].to_string())
