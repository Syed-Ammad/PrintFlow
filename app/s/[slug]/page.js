'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { defaultSettings, priceDoc } from '@/lib/pricing';

const MAX = 25 * 1024 * 1024, MAX_FILES = 10;
const vib = (p = 12) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
const isImg = (n) => /\.(jpe?g|png)$/i.test(n);

async function countPages(file) {
  if (isImg(file.name)) return 1;
  const { PDFDocument } = await import('pdf-lib'); // loaded only when needed: faster first load on phones
  return (await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true })).getPageCount();
}
function useCountUp(v) {
  const [x, setX] = useState(v); const from = useRef(v);
  useEffect(() => {
    const a = from.current, t0 = performance.now(); let raf;
    const tick = (t) => { const p = Math.min(1, (t - t0) / 300); setX(Math.round(a + (v - a) * p)); if (p < 1) raf = requestAnimationFrame(tick); else from.current = v; };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [v]);
  return x;
}
const formatExtraKey = (k) => k.replace(/^custom_/, '').replace(/_[0-9a-f]{4}$/, '').replace(/_/g, ' ');
const describe = (s, labelMap = {}) => {
  const parts = [s.size, s.color ? 'Colour' : 'B&W', `${s.duplex ? 'Double' : 'Single'}-sided`, `${s.copies} ${s.copies > 1 ? 'copies' : 'copy'}`];
  for (const k of ['binding', 'stapling', 'lamination']) if (s[k]) parts.push(k === 'binding' ? 'Spiral binding' : k[0].toUpperCase() + k.slice(1));
  if (Array.isArray(s.customExtras)) for (const k of s.customExtras) parts.push(labelMap[k] || formatExtraKey(k));
  return parts.join(' · ');
};

function Seg({ options, value, onChange }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, label, sub, disabled]) => (
        <button key={String(v)} type="button" disabled={disabled} aria-pressed={value === v} onClick={() => { vib(8); onChange(v); }}
          className={`min-h-12 px-2 py-1.5 rounded-xl border text-center transition active:scale-95 disabled:opacity-35 disabled:active:scale-100 ${value === v ? 'bg-brand text-white border-brand shadow-sm shadow-blue-600/20' : 'bg-surface text-ink border-line hover:bg-bg'}`}>
          <span className="block text-sm font-semibold leading-tight">{label}</span>
          {sub && <span className={`block text-[11px] mt-0.5 leading-tight ${value === v ? 'text-white/80' : 'text-mute'}`}>{sub}</span>}
        </button>
      ))}
    </div>
  );
}

const FileIcon = ({ it }) => it.thumb
  ? <img src={it.thumb} alt="" className="w-11 h-11 rounded-xl object-cover bg-bg border border-line shrink-0" />
  : <div className="w-11 h-11 rounded-xl bg-red-50 text-red-600 grid place-items-center text-[11px] font-bold shrink-0">PDF</div>;

function PaperPreview({ s, pages, price, prices }) {
  const landscape = s.orientation === 'landscape';
  const sizeScale = s.size === 'A3' ? 'scale-105' : s.size === 'A5' ? 'scale-90' : '';
  const rate = prices[`${s.size.toLowerCase()}_${s.color ? 'color' : 'bw'}`];
  return (
    <div className="rounded-xl bg-bg p-3 flex items-center gap-3.5 border border-line/60">
      <div className="w-16 h-16 grid place-items-center shrink-0">
        <div className={`relative transition-all duration-200 ${sizeScale}`}>
          {s.duplex && <div className={`absolute -right-1 -bottom-1 rounded border border-line bg-slate-200/80 ${landscape ? 'w-12 h-9' : 'w-9 h-12'}`} />}
          <div className={`relative rounded border bg-white p-1.5 flex flex-col justify-between shadow-sm transition-all duration-200 ${landscape ? 'w-12 h-9' : 'w-9 h-12'} ${s.lamination ? 'border-brand/60 ring-2 ring-blue-100' : 'border-slate-300'}`}>
            {s.binding && <span className="absolute -left-1 inset-y-1 w-1 flex flex-col justify-between">{[0, 1, 2, 3].map((k) => <span key={k} className="w-1.5 h-1 rounded-full bg-slate-500" />)}</span>}
            {s.stapling && !s.binding && <span className="absolute left-1 top-1 w-1.5 h-0.5 bg-slate-500 -rotate-45 rounded" />}
            <div className="space-y-1">
              <div className={`h-1 rounded-full ${s.color ? 'bg-brand' : 'bg-slate-600'} w-4/5`} />
              <div className={`h-1 rounded-full ${s.color ? 'bg-amber-400' : 'bg-slate-300'} w-full`} />
              <div className={`h-1 rounded-full ${s.color ? 'bg-emerald-500' : 'bg-slate-300'} w-2/3`} />
            </div>
            <span className="text-[7px] font-bold text-mute self-end leading-none">{s.size}</span>
          </div>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-xs font-semibold text-mute uppercase tracking-wider">{s.color ? 'Colour' : 'B&W'} · {s.duplex ? '2-sided' : '1-sided'}</p>
          <p className="text-lg font-bold text-ink shrink-0">{price != null ? `Rs. ${price}` : '—'}</p>
        </div>
        <p className="text-xs text-mute mt-0.5">
          {pages != null && rate != null
            ? `${pages} pg × Rs. ${rate} × ${s.copies}${s.duplex && prices.double_discount ? ` (−${prices.double_discount}%)` : ''}`
            : 'Select an available option'}
        </p>
      </div>
    </div>
  );
}

export default function ShopPage({ params }) {
  const { slug } = params;
  const [info, setInfo] = useState(null);
  const [step, setStep] = useState(0);
  const [items, setItems] = useState([]);
  const [cur, setCur] = useState(0);
  const [err, setErr] = useState('');
  const [phone, setPhone] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [drag, setDrag] = useState(false);
  const [done, setDone] = useState(null);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [recent, setRecent] = useState([]);
  const [showRates, setShowRates] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [appliedAll, setAppliedAll] = useState(false);
  const [copiesDraft, setCopiesDraft] = useState(null);
  const thumbsRef = useRef(new Set());

  useEffect(() => {
    fetch(`/api/shop/${slug}`).then((r) => r.json()).then(setInfo).catch(() => setInfo({ error: true }));
    try { setRecent(JSON.parse(localStorage.getItem('pf_recent') || '[]')); } catch {}
    return () => { thumbsRef.current.forEach((u) => URL.revokeObjectURL(u)); thumbsRef.current.clear(); };
  }, [slug]);

  useEffect(() => { setCopiesDraft(null); }, [cur, step]);

  const prices = useMemo(() => (info?.prices ? Object.fromEntries(info.prices.map((p) => [p.key, p.value])) : {}), [info]);
  const priceLabels = useMemo(() => (info?.prices ? Object.fromEntries(info.prices.map((p) => [p.key, p.label])) : {}), [info]);
  const customExtraItems = useMemo(() => (info?.prices ? info.prices.filter((p) => p.key.startsWith('custom_')) : []), [info]);
  const calc = items.map((it) => priceDoc(prices, it.pages, it.settings));
  const total = calc.reduce((s, c) => s + (c.price || 0), 0);
  const hasError = calc.some((c) => c.error);
  const shownTotal = useCountUp(total);
  const open = info?.shop?.accepting;

  async function addFiles(list) {
    setErr(''); setReading(true);
    let count = items.length;
    for (const file of Array.from(list)) {
      if (count >= MAX_FILES) { setErr(`You can upload up to ${MAX_FILES} files per order`); break; }
      if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) { setErr(`${file.name}: only PDF, JPG and PNG are supported`); continue; }
      if (file.size > MAX) { setErr(`${file.name}: file is too large (max 25 MB)`); continue; }
      if (items.some((i) => i.file.name === file.name && i.file.size === file.size)) { setErr(`${file.name} is already added`); continue; }
      try {
        const pages = await countPages(file);
        const thumb = isImg(file.name) ? URL.createObjectURL(file) : null;
        if (thumb) thumbsRef.current.add(thumb);
        const id = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setItems((p) => [...p, { id, file, pages, settings: defaultSettings(), thumb }]);
        count++;
        vib(10);
      } catch { setErr(`${file.name}: could not read this PDF. Is it password protected?`); }
    }
    setReading(false);
  }
  const setS = (i, patch) => setItems((p) => p.map((it, j) => (j === i ? { ...it, settings: { ...it.settings, ...patch } } : it)));
  const remove = (i) => {
    const thumb = items[i]?.thumb;
    if (thumb) { URL.revokeObjectURL(thumb); thumbsRef.current.delete(thumb); }
    setItems((p) => p.filter((_, j) => j !== i));
    setCur((c) => Math.max(0, Math.min(c, items.length - 2)));
  };

  function submit() {
    setBusy(true); setErr(''); setProgress(0);
    const fd = new FormData();
    fd.append('meta', JSON.stringify({ slug, phone, customerNote, paymentMethod: info?.shop?.online_payments ? payMethod : 'cash', settings: items.map((i) => i.settings) }));
    items.forEach((i) => fd.append('files', i.file));
    const x = new XMLHttpRequest();
    x.open('POST', '/api/orders');
    x.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    x.onerror = () => { setBusy(false); setErr('Network problem. Check your connection and try again.'); };
    x.onload = () => {
      setBusy(false);
      let d = {}; try { d = JSON.parse(x.responseText); } catch {}
      if (x.status !== 200) return setErr(d.error || 'Could not place order');
      vib([30, 40, 30]); setDone(d);
      try {
        const list = [{ no: d.orderNo, t: d.token, shop: info.shop.name }, ...recent].slice(0, 5);
        setRecent(list);
        localStorage.setItem('pf_recent', JSON.stringify(list));
      } catch {}
    };
    x.send(fd);
  }

  async function shareLink(order) {
    const url = `${location.origin}/track/${order.orderNo}?t=${order.token}`;
    if (navigator.share) {
      try { await navigator.share({ title: `PrintFlow ${order.orderNo}`, text: 'Track my print order', url }); return; } catch {}
    }
    try { await navigator.clipboard?.writeText(url); setShared(true); setTimeout(() => setShared(false), 1800); } catch {}
  }

  if (!info) return <main className="max-w-md mx-auto p-5 space-y-3"><div className="card h-20 animate-pulse bg-slate-100" /><div className="card h-44 animate-pulse bg-slate-100" /></main>;
  if (info.error) return <main className="max-w-md mx-auto p-6"><div className="card text-center space-y-2"><p className="font-semibold">Shop not found</p><p className="text-sm text-mute">Please scan the shop QR code again.</p></div></main>;

  if (done) return (
    <main className="max-w-md mx-auto p-5 pt-10 text-center space-y-4">
      <div className="pop mx-auto w-16 h-16 rounded-full bg-green-100 text-green-600 grid place-items-center text-3xl">✓</div>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Order placed</h1>
        <p className="text-sm text-mute">Show this number at the counter</p>
      </div>
      <div className="card slide-up space-y-2">
        <p className="text-2xl font-bold tracking-wide">{done.orderNo}</p>
        <div className="flex justify-center gap-2">
          <button className="btn2 btn-sm" onClick={() => { navigator.clipboard?.writeText(done.orderNo); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy number'}</button>
          <button className="btn2 btn-sm" onClick={() => shareLink(done)}>{shared ? 'Link copied ✓' : 'Share link'}</button>
        </div>
      </div>
      {done.payment?.checkoutUrl ? (
        <p className="pill bg-blue-50 text-brand !text-sm !px-3.5 !py-1">Complete online payment of Rs. {done.total}</p>
      ) : (
        <p className="pill bg-amber-100 text-amber-800 !text-sm !px-3.5 !py-1">Pay Rs. {done.total} cash at counter</p>
      )}
      <div className="space-y-2.5 pt-2">
        {done.payment?.checkoutUrl && (
          <a className="btn flex items-center justify-center w-full" href={done.payment.checkoutUrl}>Pay Rs. {done.total} online now</a>
        )}
        <a className={`${done.payment?.checkoutUrl ? 'btn2' : 'btn'} flex items-center justify-center w-full`} href={`/track/${done.orderNo}?t=${done.token}`}>Track my order</a>
        <button className="btn2 w-full" onClick={() => {
          thumbsRef.current.forEach((u) => URL.revokeObjectURL(u));
          thumbsRef.current.clear();
          setDone(null); setItems([]); setStep(0); setCur(0); setPhone(''); setCustomerNote(''); setPayMethod('cash'); setErr(''); setProgress(0);
        }}>Place another order</button>
      </div>
    </main>
  );

  const { shop } = info;
  const canNext = step === 0 ? items.length > 0 && !reading : step === 1 ? !hasError : !busy;
  const it = items[cur], s = it?.settings;
  const hasSize = (sz) => prices[`${sz.toLowerCase()}_bw`] != null || prices[`${sz.toLowerCase()}_color`] != null;
  const rateBw = s && prices[`${s.size.toLowerCase()}_bw`];
  const rateCol = s && prices[`${s.size.toLowerCase()}_color`];

  return (
    <main className="max-w-md mx-auto p-4 pb-36 space-y-4">
      <header className="card flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`pill ${open ? 'bg-green-100 text-green-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'}`}>
              {open && <span className="w-1.5 h-1.5 rounded-full bg-green-600 dark:bg-emerald-400 animate-pulse" />}
              {open ? `~${info.waitMinutes}m wait` : 'Closed'}
            </span>
            <button type="button" onClick={() => setShowRates(true)} className="text-xs font-semibold text-brand px-2 py-0.5 rounded-md hover:bg-blue-50 dark:hover:bg-blue-500/15 transition">Rates</button>
            <button type="button" onClick={() => setShowHelp(true)} className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 px-2 py-0.5 rounded-md bg-indigo-50/80 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition">? Help</button>
          </div>
          <h1 className="text-lg font-bold truncate mt-1">{shop.name}</h1>
          <p className="text-xs text-mute truncate">{shop.address} · {shop.hours}</p>
        </div>
      </header>

      {!open && <div role="alert" className="rounded-xl bg-red-50 text-red-700 p-3 text-sm font-medium">This shop is not taking new orders right now. Please try again later.</div>}

      <ol className="flex items-center gap-2" aria-label="Progress">
        {['Files', 'Options', 'Review'].map((l, i) => (
          <li key={l} className="flex-1">
            <button disabled={i > step || (i > 0 && !items.length)} onClick={() => setStep(i)} className="w-full text-left py-1">
              <div className={`h-1.5 rounded-full transition-all ${i <= step ? 'bg-brand' : 'bg-line'}`} />
              <span className={`text-xs mt-1 block ${i === step ? 'font-bold text-brand' : 'text-mute'}`}>{i + 1}. {l}</span>
            </button>
          </li>))}
      </ol>

      {step === 0 && <div className="space-y-3 slide-up">
        <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); open && addFiles(e.dataTransfer.files); }}
          className={`block rounded-2xl border-2 border-dashed text-center py-9 px-4 transition ${open ? 'cursor-pointer active:scale-[.99]' : 'opacity-50'} ${drag ? 'border-brand bg-blue-50 dark:bg-blue-500/15' : 'border-line bg-surface'}`}>
          <input type="file" multiple disabled={!open} accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/*" className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-500/20 text-brand grid place-items-center mb-2.5">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
          </div>
          <p className="font-semibold text-base">{reading ? 'Reading document…' : items.length ? 'Add more documents' : 'Tap to upload documents'}</p>
          <p className="text-xs text-mute mt-1">PDF, JPG, PNG · up to 25 MB each · max {MAX_FILES} files</p>
        </label>
        {err && <p role="alert" className="text-red-600 dark:text-red-300 text-sm bg-red-50 dark:bg-red-500/15 rounded-xl p-3">{err}</p>}
        {items.map((x, i) => (
          <div key={x.id} className="card !p-3 flex items-center gap-3 slide-up">
            <FileIcon it={x} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-sm truncate">{x.file.name}</p>
              <p className="text-xs text-mute mt-0.5">{x.pages} page{x.pages > 1 && 's'} · {(x.file.size / 1048576).toFixed(1)} MB</p>
            </div>
            <button aria-label={`Remove ${x.file.name}`} className="w-10 h-10 rounded-xl text-mute hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 grid place-items-center text-lg transition" onClick={() => remove(i)}>✕</button>
          </div>))}
        {recent.length > 0 && !items.length && (
          <div className="card space-y-1.5">
            <p className="lbl !mb-1">Recent orders</p>
            {recent.map((r) => (
              <a key={r.no} href={`/track/${r.no}?t=${r.t}`} className="flex justify-between items-center text-sm min-h-10 rounded-xl px-2 -mx-2 hover:bg-bg">
                <span className="font-semibold text-brand">{r.no}</span>
                <span className="text-xs text-mute">{r.shop} →</span>
              </a>
            ))}
          </div>
        )}
      </div>}

      {step === 1 && it && <div className="space-y-3 slide-up">
        {items.length > 1 && <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">{items.map((x, i) => (
          <button key={x.id} onClick={() => setCur(i)} className={`shrink-0 max-w-[10.5rem] truncate min-h-10 px-3.5 rounded-full text-xs font-semibold border transition ${i === cur ? 'bg-brand text-white border-brand' : 'bg-surface border-line text-mute'}`}>{x.file.name}</button>))}</div>}
        <section className="card space-y-4">
          <div className="flex items-center gap-3">
            <FileIcon it={it} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-sm truncate">{it.file.name}</p>
              <p className="text-xs text-mute">{it.pages} total page{it.pages > 1 && 's'}</p>
            </div>
          </div>

          <PaperPreview s={s} pages={calc[cur].pages} price={calc[cur].price} prices={prices} />

          <div>
            <p className="lbl">Paper size</p>
            <Seg value={s.size} onChange={(v) => {
              const patch = { size: v };
              if (prices[`${v.toLowerCase()}_${s.color ? 'color' : 'bw'}`] == null) {
                if (prices[`${v.toLowerCase()}_${!s.color ? 'color' : 'bw'}`] != null) patch.color = !s.color;
              }
              setS(cur, patch);
            }} options={['A4', 'A3', 'A5'].map((x) => [x, x, null, !hasSize(x)])} />
          </div>

          <div>
            <p className="lbl">Colour</p>
            <Seg value={s.color} onChange={(v) => setS(cur, { color: v })} options={[
              [false, 'B&W', rateBw != null ? `Rs. ${rateBw}/pg` : 'N/A', rateBw == null],
              [true, 'Colour', rateCol != null ? `Rs. ${rateCol}/pg` : 'N/A', rateCol == null],
            ]} />
          </div>

          <div>
            <p className="lbl">Sides</p>
            <Seg value={s.duplex} onChange={(v) => setS(cur, { duplex: v })} options={[
              [false, 'Single-sided', null, false],
              [true, 'Double-sided', prices.double_discount ? `${prices.double_discount}% off` : null, false],
            ]} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="lbl !mb-0">Copies</p>
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label="Fewer copies" className="btn2 !px-0 w-11 !min-h-11" onClick={() => { vib(8); setCopiesDraft(null); setS(cur, { copies: Math.max(1, s.copies - 1) }); }}>−</button>
                <input
                  aria-label="Number of copies"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  className="inp !w-16 !min-h-11 text-center font-bold !px-1"
                  value={copiesDraft !== null ? copiesDraft : s.copies}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCopiesDraft(val);
                    const n = Math.floor(+val);
                    if (Number.isFinite(n) && n >= 1 && n <= 500) setS(cur, { copies: n });
                  }}
                  onBlur={() => {
                    const n = Math.floor(+(copiesDraft ?? s.copies));
                    setS(cur, { copies: Number.isFinite(n) ? Math.min(500, Math.max(1, n)) : 1 });
                    setCopiesDraft(null);
                  }}
                />
                <button type="button" aria-label="More copies" className="btn2 !px-0 w-11 !min-h-11" onClick={() => { vib(8); setCopiesDraft(null); setS(cur, { copies: Math.min(500, s.copies + 1) }); }}>+</button>
              </div>
            </div>
            <div className="flex gap-1.5 justify-end">
              {[1, 2, 5, 10].map((n) => (
                <button key={n} type="button" onClick={() => { vib(6); setCopiesDraft(null); setS(cur, { copies: n }); }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition ${s.copies === n ? 'bg-brand text-white border-brand' : 'bg-surface border-line text-mute'}`}>{n}×</button>
              ))}
            </div>
          </div>

          <div>
            <p className="lbl">Pages to print</p>
            <Seg value={s.range} onChange={(v) => setS(cur, { range: v })} options={[['all', `All (${it.pages})`], ['custom', 'Custom range']]} />
            {s.range === 'custom' && (
              <input className="inp mt-2" inputMode="text" placeholder="e.g. 1-5, 8, 10-12" value={s.rangeText} onChange={(e) => setS(cur, { rangeText: e.target.value })} />
            )}
          </div>

          <div>
            <p className="lbl">Orientation</p>
            <Seg value={s.orientation} onChange={(v) => setS(cur, { orientation: v })} options={[['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]} />
          </div>

          {(['binding', 'stapling', 'lamination'].some((k) => prices[k] != null) || customExtraItems.length > 0) && <div><p className="lbl">Finishing & extras</p>
            <div className="grid gap-2">
              {['binding', 'stapling', 'lamination'].filter((k) => prices[k] != null).map((k) => (
                <label key={k} className={`flex items-center justify-between min-h-12 px-3.5 rounded-xl border cursor-pointer transition ${s[k] ? 'border-brand bg-blue-50/70 dark:bg-blue-500/15' : 'border-line'}`}>
                  <div>
                    <span className="font-medium text-sm block">{priceLabels[k] || (k === 'binding' ? 'Spiral binding' : k[0].toUpperCase() + k.slice(1))}</span>
                    <span className="text-[11px] text-mute">+ Rs. {prices[k]} / copy{s.copies > 1 ? ` (Rs. ${prices[k] * s.copies})` : ''}</span>
                  </div>
                  <input type="checkbox" className="w-5 h-5 accent-brand" checked={s[k]} onChange={(e) => { vib(6); setS(cur, { [k]: e.target.checked }); }} />
                </label>))}
              {customExtraItems.map((item) => {
                const picked = Array.isArray(s.customExtras) && s.customExtras.includes(item.key);
                return (
                  <label key={item.key} className={`flex items-center justify-between min-h-12 px-3.5 rounded-xl border cursor-pointer transition ${picked ? 'border-brand bg-blue-50/70 dark:bg-blue-500/15' : 'border-line'}`}>
                    <div>
                      <span className="font-medium text-sm block">{item.label}</span>
                      <span className="text-[11px] text-mute">+ Rs. {item.value} / copy{s.copies > 1 ? ` (Rs. ${item.value * s.copies})` : ''}</span>
                    </div>
                    <input type="checkbox" className="w-5 h-5 accent-brand" checked={picked} onChange={(e) => {
                      vib(6);
                      const prev = Array.isArray(s.customExtras) ? s.customExtras : [];
                      const next = e.target.checked ? [...new Set([...prev, item.key])] : prev.filter((k) => k !== item.key);
                      setS(cur, { customExtras: next });
                    }} />
                  </label>
                );
              })}
            </div></div>}

          {calc[cur].error && <p role="alert" className="text-sm rounded-xl p-3 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300">{calc[cur].error}</p>}

          {items.length > 1 && <button className="btn2 btn-sm w-full" onClick={() => {
            setItems((p) => p.map((x) => ({ ...x, settings: { ...s, ...(Array.isArray(s.customExtras) ? { customExtras: [...s.customExtras] } : {}) } })));
            vib(15); setAppliedAll(true); setTimeout(() => setAppliedAll(false), 1600);
          }}>{appliedAll ? 'Applied to all files ✓' : 'Apply these settings to all files'}</button>}
        </section>
      </div>}

      {step === 2 && <div className="space-y-3 slide-up">
        {items.map((x, i) => (
          <div key={x.id} className="card space-y-1.5">
            <div className="flex justify-between gap-2 items-center"><p className="font-semibold text-sm truncate">{x.file.name}</p><b className="shrink-0">Rs. {calc[i].price}</b></div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-mute">{calc[i].pages} pg · {describe(x.settings, priceLabels)}</p>
              <button className="text-brand text-xs font-semibold shrink-0 py-1 px-2 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-500/20" onClick={() => { setCur(i); setStep(1); }}>Edit</button>
            </div>
          </div>))}
        <div className="card flex justify-between items-center text-base font-bold"><span>Total payable</span><span className="text-xl text-brand">Rs. {total}</span></div>
        <div className="card space-y-3">
          <p className="lbl !mb-0">Payment</p>
          <button
            type="button"
            aria-pressed={payMethod === 'cash'}
            onClick={() => { vib(8); setPayMethod('cash'); }}
            className={`w-full text-left rounded-xl p-3 transition ${payMethod === 'cash' ? 'border-2 border-brand bg-blue-50/70 dark:bg-blue-500/15' : 'border border-line bg-surface'}`}
          >
            <p className="font-semibold text-sm">Pay cash at counter</p>
            <p className="text-xs text-mute">Pay when collecting your prints</p>
          </button>
          {shop.online_payments ? (
            <button
              type="button"
              aria-pressed={payMethod === 'online'}
              onClick={() => { vib(8); setPayMethod('online'); }}
              className={`w-full text-left rounded-xl p-3 transition ${payMethod === 'online' ? 'border-2 border-brand bg-blue-50/70 dark:bg-blue-500/15' : 'border border-line bg-surface'}`}
            >
              <p className="font-semibold text-sm">
                Pay online ({shop.payment_provider === 'easypaisa' ? 'Easypaisa' : shop.payment_provider === 'jazzcash' ? 'JazzCash' : 'Easypaisa / JazzCash Sandbox'})
              </p>
              <p className="text-xs text-mute">Instant server-verified payment</p>
            </button>
          ) : (
            <div className="rounded-xl border border-line p-3 opacity-50">
              <p className="font-semibold text-sm">Pay online</p>
              <p className="text-xs text-mute">Not enabled by this shop yet</p>
            </div>
          )}
          <div><label className="lbl block" htmlFor="ph">Phone number (optional)</label><input id="ph" className="inp" inputMode="tel" autoComplete="tel" placeholder="+92 300 1234567" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div>
            <div className="flex justify-between items-baseline">
              <label className="lbl block" htmlFor="cnote">Print instructions (optional)</label>
              <span className="text-[11px] text-mute">{customerNote.length}/240</span>
            </div>
            <textarea
              id="cnote"
              rows={2}
              maxLength={240}
              className="inp !min-h-20 py-2.5 text-sm resize-none"
              placeholder="e.g. Bind all files together, thick cover, staple top-left"
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-mute text-center px-2">Files are used only for this print job and deleted automatically after collection.</p>
        {err && <p role="alert" className="text-red-600 dark:text-red-300 text-sm bg-red-50 dark:bg-red-500/15 rounded-xl p-3">{err}</p>}
      </div>}

      {showRates && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setShowRates(false)}>
          <div role="dialog" aria-modal="true" aria-label="Shop price list" onClick={(e) => e.stopPropagation()} className="slide-up bg-surface/90 dark:bg-surface/85 backdrop-blur-2xl text-ink border border-white/60 dark:border-white/15 shadow-2xl w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-5 space-y-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center"><h2 className="font-bold text-base">Shop price list</h2><button aria-label="Close" className="w-9 h-9 rounded-full hover:bg-bg" onClick={() => setShowRates(false)}>✕</button></div>
            <ul className="text-sm divide-y divide-line/60">{info.prices.map((p) => <li key={p.key} className="flex justify-between py-2"><span className="text-mute">{p.label}</span><b>{p.key === 'double_discount' ? `${p.value}%` : `Rs. ${p.value}`}</b></li>)}</ul>
          </div>
        </div>
      )}

      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setShowHelp(false)}>
          <div role="dialog" aria-modal="true" aria-label="How to print" onClick={(e) => e.stopPropagation()} className="slide-up bg-surface/90 dark:bg-surface/85 backdrop-blur-2xl text-ink border border-white/60 dark:border-white/15 shadow-2xl w-full md:max-w-md rounded-t-2xl md:rounded-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-h-[85vh] overflow-y-auto">
            <div className="flex justify-between items-center">
              <div>
                <h2 className="font-bold text-base">How to Print — Step by Step</h2>
                <p className="text-xs text-mute">Quick guide for {shop.name}</p>
              </div>
              <button aria-label="Close" className="w-9 h-9 rounded-full hover:bg-bg" onClick={() => setShowHelp(false)}>✕</button>
            </div>
            <ol className="space-y-3 text-sm">
              <li className="flex gap-3">
                <span className="w-7 h-7 rounded-full bg-brand text-white font-bold text-xs grid place-items-center shrink-0">1</span>
                <div>
                  <p className="font-semibold">Upload your files</p>
                  <p className="text-xs text-mute mt-0.5">Tap the upload box and pick your PDF, JPG, or PNG files (up to {MAX_FILES} files, 25 MB each). Tap <b>Continue</b>.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-7 h-7 rounded-full bg-brand text-white font-bold text-xs grid place-items-center shrink-0">2</span>
                <div>
                  <p className="font-semibold">Choose your print options</p>
                  <p className="text-xs text-mute mt-0.5">Pick paper size (A4/A3/A5), B&amp;W or Colour, Single or Double-sided, copies, page range, and any extras (binding, stapling, etc.). The total price updates live.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-7 h-7 rounded-full bg-brand text-white font-bold text-xs grid place-items-center shrink-0">3</span>
                <div>
                  <p className="font-semibold">Review &amp; place your order</p>
                  <p className="text-xs text-mute mt-0.5">Check your total, choose Cash at counter{shop.online_payments ? ' or Pay online' : ''}, add any special instructions if needed, and tap <b>Place order</b>.</p>
                </div>
              </li>
              <li className="flex gap-3">
                <span className="w-7 h-7 rounded-full bg-emerald-600 text-white font-bold text-xs grid place-items-center shrink-0">4</span>
                <div>
                  <p className="font-semibold">Show your order number &amp; collect</p>
                  <p className="text-xs text-mute mt-0.5">You will get an order number (e.g. <b>PF-001</b>) with live status updates. When it says <b>Ready</b>, show your order number at the counter and collect your prints.</p>
                </div>
              </li>
            </ol>
            <div className="rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-400/20 p-3 text-xs text-mute">
              <b className="text-ink">Privacy:</b> Your files are only used to print your order and are automatically deleted after collection.
            </div>
            <button type="button" className="btn w-full" onClick={() => setShowHelp(false)}>Got it</button>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 bg-surface/80 dark:bg-surface/75 backdrop-blur-xl border-t border-white/60 dark:border-white/10 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {busy && <div className="max-w-md mx-auto mb-2"><div className="h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} /></div><p className="text-xs text-mute mt-1">Uploading {progress}%</p></div>}
          <div className="max-w-md mx-auto flex items-center gap-2.5">
            {step > 0 && (
              <button type="button" aria-label="Back" disabled={busy} className="btn2 !px-0 w-12 shrink-0" onClick={() => { vib(8); setStep(step - 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>←</button>
            )}
            <div className="min-w-[5rem]"><p className="text-[11px] text-mute">{step === 0 ? `${items.length} file${items.length > 1 ? 's' : ''}` : 'Total'}</p><p className="text-lg font-bold leading-tight">{step === 0 ? 'Ready' : `Rs. ${shownTotal}`}</p></div>
            <button className="btn flex-1" disabled={!canNext || !open} onClick={() => { vib(10); window.scrollTo({ top: 0, behavior: 'smooth' }); step < 2 ? setStep(step + 1) : submit(); }}>
              {step === 0 ? 'Continue' : step === 1 ? 'Review order' : busy ? 'Placing order…' : 'Place order'}</button>
          </div>
        </div>)}
    </main>
  );
}
