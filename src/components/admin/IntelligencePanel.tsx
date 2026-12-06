// Admin: the intelligence engine (rules, config, flags, experiments, segments, ads, insights, logs).
// Reads come straight from the database (admins can read the ie_* tables). Every change goes through the validated
// "ie-admin" function, which only super admins may call. Admins who are not super admins see everything read-only.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel, StatusDot } from '@/components/dashboard/DashboardShell';
import { supabase } from '@/integrations/supabase/client';
import { compare } from '@/lib/ieStats';

const db = supabase as any;
const TABS = [['overview', 'Overview'], ['rules', 'Rules'], ['config', 'Config and flags'], ['experiments', 'Experiments'], ['segments', 'Segments'], ['ads', 'Ads'], ['insights', 'Insights'], ['logs', 'Logs']] as const;
type Tab = (typeof TABS)[number][0];
const area = 'w-full rounded-md border border-input bg-background p-2 font-mono text-xs';
const fmt = (n: number | null | undefined) => (n == null ? '-' : Number(n).toLocaleString());
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function useSuper() {
  return useQuery<boolean>({ queryKey: ['ie-is-super'], queryFn: async () => { const { data: u } = await supabase.auth.getUser(); if (!u.user) return false; const { data } = await db.rpc('is_super_admin', { _uid: u.user.id }); return data === true; } });
}

/** Calls the validated admin function. Returns the reply, or null after showing what was wrong. */
async function admin(action: string, body: Record<string, unknown> = {}): Promise<any | null> {
  const { data, error } = await supabase.functions.invoke('ie-admin', { body: { action, ...body } });
  const reply = data;
  if (error && !data) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.errors) msg = j.errors.join('\n'); else if (j?.error) msg = j.error; } catch { /* keep message */ }
    toast.error(msg); return null;
  }
  if (reply && reply.ok === false) { toast.error((reply.errors ?? [reply.error ?? 'Not saved']).join('\n')); return null; }
  return reply;
}

export default function IntelligencePanel() {
  const [tab, setTab] = useState<Tab>('overview');
  const { data: isSuper } = useSuper();
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Controls how the site adapts to visitors: which shelves come first, which coupon is shown, how many sponsored banners appear, and which experiments run. The engine never changes a price that is charged. Visitors who have not allowed analytics cookies always get the same default site.</p>
      {isSuper === false && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">You can look at everything here, but only super admins can change it.</p>}
      <div className="flex flex-wrap gap-1 border-b border-border">{TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-sm ${tab === k ? 'border-b-2 border-primary font-medium' : 'text-muted-foreground'}`}>{l}</button>)}</div>
      {tab === 'overview' && <Overview canEdit={!!isSuper} />}
      {tab === 'rules' && <Rules canEdit={!!isSuper} />}
      {tab === 'config' && <ConfigAndFlags canEdit={!!isSuper} />}
      {tab === 'experiments' && <Experiments canEdit={!!isSuper} />}
      {tab === 'segments' && <Segments canEdit={!!isSuper} />}
      {tab === 'ads' && <Ads />}
      {tab === 'insights' && <Insights canEdit={!!isSuper} />}
      {tab === 'logs' && <Logs />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ overview
function Overview({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: st } = useQuery<any>({ queryKey: ['ie-state'], queryFn: async () => (await db.from('ie_config_state').select('*').maybeSingle()).data });
  const { data: n } = useQuery<any>({ queryKey: ['ie-counts'], queryFn: async () => {
    const c = async (t: string, f?: (q: any) => any) => { let q = db.from(t).select('*', { count: 'exact', head: true }); if (f) q = f(q); return (await q).count ?? 0; };
    return { subjects: await c('ie_subjects'), profiled: await c('ie_user_attributes'), highChurn: await c('ie_predictions', q => q.eq('kind', 'churn_risk').gte('score', 0.5)),
      rules: await c('ie_rules', q => q.eq('enabled', true)), running: await c('ie_experiments', q => q.eq('status', 'running')) };
  } });
  const toggle = async () => { if (!st) return; if (!st.engine_on && !confirm('Switch the engine ON? Visitors who allowed analytics will start receiving your rules, config and experiments.')) return; if (await admin('set_engine', { on: !st.engine_on })) { toast.success(st.engine_on ? 'Engine is off. Everyone sees the default site.' : 'Engine is on.'); qc.invalidateQueries({ queryKey: ['ie-state'] }); } };
  return (
    <div className="space-y-4">
      <Panel title="Engine" action={canEdit && st && <Button size="sm" variant={st.engine_on ? 'outline' : 'default'} onClick={toggle}>{st.engine_on ? 'Switch off' : 'Switch on'}</Button>}>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <StatusDot tone={st?.engine_on ? 'good' : 'idle'}>{st?.engine_on ? 'On' : 'Off (everyone sees the default site)'}</StatusDot>
          <span>Live config version: <b>{st?.live_version ?? '-'}</b></span>
        </div>
      </Panel>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[['Visitors on record', n?.subjects], ['With a profile', n?.profiled], ['High churn risk', n?.highChurn], ['Rules switched on', n?.rules], ['Experiments running', n?.running]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg border border-border bg-card p-3"><div className="text-xs text-muted-foreground">{l}</div><div className="font-heading text-xl">{fmt(v as number)}</div></div>))}
      </div>
      <p className="text-xs text-muted-foreground">Profiles only exist for visitors who allowed analytics cookies. Churn risk is a simple score from recent activity; open the Insights tab for the reasons behind it.</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ rules
const RULE_TEMPLATE = JSON.stringify({ conditions: { and: [{ attr: 'orders_count', eq: 0 }, { attr: 'product_views_7d', gte: 3 }] }, actions: { config: { 'home.featured_category': '' } } }, null, 2);
function Rules({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: rules = [] } = useQuery<any[]>({ queryKey: ['ie-rules'], queryFn: async () => (await db.from('ie_rules').select('*, ie_rule_versions!ie_rule_versions_rule_id_fkey(id, version, created_at, note)').order('priority', { ascending: false })).data ?? [] });
  const [f, setF] = useState({ rule_key: '', label: '', priority: '10', exclusive_group: '', starts_at: '', expires_at: '', note: '' });
  const [def, setDef] = useState(RULE_TEMPLATE);
  const [attrs, setAttrs] = useState('{"orders_count": 0, "product_views_7d": 4}');
  const [dry, setDry] = useState<string>('');
  const parse = (s: string) => { try { return JSON.parse(s); } catch { toast.error('That is not valid JSON.'); return undefined; } };
  const payload = () => { const d = parse(def); if (d === undefined) return null; return { rule_key: f.rule_key.trim(), label: f.label, priority: Number(f.priority), exclusive_group: f.exclusive_group.trim() || null, starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null, expires_at: f.expires_at ? new Date(f.expires_at).toISOString() : null, definition: d }; };
  const check = async () => { const r = payload(); if (!r) return; const res = await admin('validate_rule', { rule: r }); if (res) { if (res.errors?.length) toast.error(res.errors.join('\n')); else toast.success('Looks valid.'); } };
  const dryRun = async () => { const d = parse(def), a = parse(attrs); if (d === undefined || a === undefined) return; const res = await admin('dry_run', { definition: d, attrs: a }); if (res) setDry(JSON.stringify(res, null, 2)); };
  const save = async () => { const r = payload(); if (!r) return; const res = await admin('save_rule', { rule: r, note: f.note }); if (res) { toast.success(`Saved as version ${res.version}. Switch the rule on below when you are ready.`); qc.invalidateQueries({ queryKey: ['ie-rules'] }); } };
  const setEnabled = async (rule_key: string, enabled: boolean) => { if (await admin('set_rule_enabled', { rule_key, enabled })) qc.invalidateQueries({ queryKey: ['ie-rules'] }); };
  const rollback = async (rule_key: string, version: number) => { if (confirm(`Make version ${version} of "${rule_key}" the live one?`) && await admin('rollback_rule', { rule_key, version })) { toast.success('Rolled back'); qc.invalidateQueries({ queryKey: ['ie-rules'] }); } };
  return (
    <div className="space-y-4">
      <Panel title="Rules" flush>
        <ul className="divide-y divide-border">{rules.map(r => {
          const vs = [...(r.ie_rule_versions ?? [])].sort((a, b) => b.version - a.version);
          const live = vs.find(v => v.id === r.live_version_id);
          return (<li key={r.id} className="space-y-1 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><b>{r.label}</b> <code className="text-xs text-muted-foreground">{r.rule_key}</code> <span className="text-xs">priority {r.priority}{r.exclusive_group ? `, group ${r.exclusive_group}` : ''}</span></div>
              <div className="flex items-center gap-2"><StatusDot tone={r.enabled ? 'good' : 'idle'}>{r.enabled ? 'On' : 'Off'}</StatusDot>
                {canEdit && <Button size="sm" variant="outline" onClick={() => setEnabled(r.rule_key, !r.enabled)}>{r.enabled ? 'Switch off' : 'Switch on'}</Button>}</div>
            </div>
            <div className="text-xs text-muted-foreground">Live: version {live?.version ?? 'none'}{r.starts_at ? `, from ${new Date(r.starts_at).toLocaleString()}` : ''}{r.expires_at ? `, until ${new Date(r.expires_at).toLocaleString()}` : ''}</div>
            {canEdit && vs.length > 1 && <div className="flex flex-wrap gap-1 text-xs">Roll back to: {vs.filter(v => v.id !== r.live_version_id).map(v => <button key={v.id} className="rounded border border-border px-2 py-0.5 hover:bg-muted" onClick={() => rollback(r.rule_key, v.version)}>v{v.version}{v.note ? ` (${v.note})` : ''}</button>)}</div>}
          </li>);
        })}{!rules.length && <li className="px-4 py-6 text-sm text-muted-foreground">No rules yet.</li>}</ul>
      </Panel>
      {canEdit && (
        <Panel title="Write or change a rule">
          <div className="grid gap-2 md:grid-cols-3">
            <Input placeholder="rule_key (e.g. new_buyer_laptops)" value={f.rule_key} onChange={e => setF({ ...f, rule_key: e.target.value })} />
            <Input placeholder="Name shown here" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} />
            <Input type="number" placeholder="Priority 0-1000 (higher wins)" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })} />
            <Input placeholder="Exclusive group (optional)" value={f.exclusive_group} onChange={e => setF({ ...f, exclusive_group: e.target.value })} />
            <label className="text-xs">Starts <Input type="datetime-local" value={f.starts_at} onChange={e => setF({ ...f, starts_at: e.target.value })} /></label>
            <label className="text-xs">Ends <Input type="datetime-local" value={f.expires_at} onChange={e => setF({ ...f, expires_at: e.target.value })} /></label>
          </div>
          <label className="mt-3 block text-xs font-medium">Conditions and actions (JSON)</label>
          <textarea className={area} rows={12} value={def} onChange={e => setDef(e.target.value)} spellCheck={false} />
          <label className="mt-2 block text-xs font-medium">Try it on a sample visitor (attributes as JSON)</label>
          <textarea className={area} rows={2} value={attrs} onChange={e => setAttrs(e.target.value)} spellCheck={false} />
          {dry && <pre className="mt-2 overflow-auto rounded bg-muted p-2 text-xs">{dry}</pre>}
          <Input className="mt-2" placeholder="Note about this version (optional)" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
          <div className="mt-3 flex flex-wrap gap-2"><Button variant="outline" onClick={check}>Check</Button><Button variant="outline" onClick={dryRun}>Try on sample visitor</Button><Button onClick={save}>Save as new version</Button></div>
          <p className="mt-2 text-xs text-muted-foreground">Saving makes a new version and makes it the live version of that rule. A new rule starts switched off.</p>
        </Panel>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ config and flags
// Forgiving reader for a config box: strict JSON first, then curly quotes, then the shape of the current value
// (a list can be typed as `deals, featured, new_arrivals`; text can be typed without quotes).
type Parsed = { ok: true; value: unknown } | { ok: false; hint: string };
function parseConfigInput(raw: string, sample: unknown): Parsed {
  const text = String(raw ?? '').trim();
  const plain = text.replace(/[“”„‟]/g, '"').replace(/[‘’]/g, "'");
  for (const t of [text, plain]) { try { return { ok: true, value: JSON.parse(t) }; } catch { /* try next */ } }
  if (Array.isArray(sample)) {
    const items = plain.replace(/^\[|\]$/g, '').split(',').map(s => s.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean);
    return items.length ? { ok: true, value: items } : { ok: false, hint: 'Type the names separated by commas, e.g. deals, featured, new_arrivals.' };
  }
  if (typeof sample === 'string') return { ok: true, value: plain.replace(/^["']|["']$/g, '') };
  if (typeof sample === 'number') return { ok: false, hint: 'Type a number, e.g. 3.' };
  if (typeof sample === 'boolean') return { ok: false, hint: 'Type true or false.' };
  return { ok: false, hint: 'Use JSON, e.g. "text", 3, true or ["a","b"].' };
}
function ConfigAndFlags({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: keys = [] } = useQuery<any[]>({ queryKey: ['ie-keys'], queryFn: async () => (await db.from('ie_config_keys').select('*').eq('is_active', true).order('key')).data ?? [] });
  const { data: st } = useQuery<any>({ queryKey: ['ie-state'], queryFn: async () => (await db.from('ie_config_state').select('*').maybeSingle()).data });
  const { data: versions = [] } = useQuery<any[]>({ queryKey: ['ie-versions'], queryFn: async () => (await db.from('ie_config_versions').select('version, note, published_at, config_values').order('version', { ascending: false }).limit(20)).data ?? [] });
  const { data: flags = [] } = useQuery<any[]>({ queryKey: ['ie-flags'], queryFn: async () => (await db.from('ie_flags').select('*').order('key')).data ?? [] });
  const live = versions.find(v => v.version === st?.live_version)?.config_values ?? {};
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const shown = (k: any) => k.key in edit ? edit[k.key] : JSON.stringify(k.key in live ? live[k.key] : k.default_value);
  const publish = async () => {
    const values: Record<string, unknown> = {};
    for (const k of keys) {
      const sample = k.key in live ? live[k.key] : k.default_value;
      const parsed = parseConfigInput(shown(k), sample);
      if (!parsed.ok) { toast.error(`${k.key}: could not read "${shown(k)}". ${parsed.hint}`); return; }
      values[k.key] = parsed.value;
    }
    const res = await admin('publish_config', { values, note }); if (res) { toast.success(`Published as version ${res.version}`); setEdit({}); setNote(''); ['ie-versions', 'ie-state'].forEach(q => qc.invalidateQueries({ queryKey: [q] })); }
  };
  const rollback = async (v: number) => { if (confirm(`Make config version ${v} the live one?`) && await admin('rollback_config', { version: v })) { toast.success('Rolled back'); ['ie-versions', 'ie-state'].forEach(q => qc.invalidateQueries({ queryKey: [q] })); } };
  const [nf, setNf] = useState({ key: '', rollout: '100', segs: '' });
  const saveFlag = async (row: any) => { const { error } = await db.from('ie_flags').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'key' }); if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ['ie-flags'] }); };
  return (
    <div className="space-y-4">
      <Panel title={`Config values (live version ${st?.live_version ?? '-'})`} flush>
        <ul className="divide-y divide-border">{keys.map(k => (
          <li key={k.key} className="grid gap-1 px-4 py-2 text-sm md:grid-cols-[1fr_16rem] md:items-center">
            <div><code className="text-xs">{k.key}</code><div className="text-xs text-muted-foreground">{k.description}{k.min_value != null || k.max_value != null ? ` (${k.min_value ?? '...'} to ${k.max_value ?? '...'})` : ''}</div></div>
            <Input disabled={!canEdit} className="font-mono text-xs" value={shown(k)} onChange={e => setEdit({ ...edit, [k.key]: e.target.value })} />
          </li>))}</ul>
        {canEdit && <div className="flex flex-wrap gap-2 border-t border-border p-3"><Input className="max-w-xs" placeholder="What changed? (optional)" value={note} onChange={e => setNote(e.target.value)} /><Button onClick={publish} disabled={!Object.keys(edit).length}>Publish new version</Button></div>}
      </Panel>
      <Panel title="Version history" flush>
        <ul className="divide-y divide-border">{versions.map(v => (<li key={v.version} className="flex items-center justify-between gap-2 px-4 py-2 text-sm"><span>v{v.version} <span className="text-xs text-muted-foreground">{new Date(v.published_at).toLocaleString()} {v.note ?? ''}</span></span>{v.version === st?.live_version ? <StatusDot tone="good">Live</StatusDot> : canEdit && <Button size="sm" variant="outline" onClick={() => rollback(v.version)}>Roll back to this</Button>}</li>))}</ul>
      </Panel>
      <Panel title="Feature flags" flush>
        <ul className="divide-y divide-border">{flags.map(fl => (
          <li key={fl.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
            <span><code>{fl.key}</code> <span className="text-xs text-muted-foreground">{fl.rollout_pct}% of visitors{fl.segment_keys?.length ? `, segments: ${fl.segment_keys.join(', ')}` : ''}</span></span>
            {canEdit && <Button size="sm" variant="outline" onClick={() => saveFlag({ ...fl, enabled: !fl.enabled })}>{fl.enabled ? 'Switch off' : 'Switch on'}</Button>}
            <StatusDot tone={fl.enabled ? 'good' : 'idle'}>{fl.enabled ? 'On' : 'Off'}</StatusDot>
          </li>))}{!flags.length && <li className="px-4 py-4 text-sm text-muted-foreground">No flags yet.</li>}</ul>
        {canEdit && <div className="flex flex-wrap gap-2 border-t border-border p-3">
          <Input className="max-w-[12rem]" placeholder="flag.key" value={nf.key} onChange={e => setNf({ ...nf, key: e.target.value })} />
          <Input className="max-w-[7rem]" type="number" placeholder="% of visitors" value={nf.rollout} onChange={e => setNf({ ...nf, rollout: e.target.value })} />
          <Input className="max-w-[14rem]" placeholder="segments (comma separated, optional)" value={nf.segs} onChange={e => setNf({ ...nf, segs: e.target.value })} />
          <Button onClick={() => { if (!/^[a-z][a-z0-9_.]{1,63}$/.test(nf.key)) return toast.error('Flag key: lowercase letters, numbers, dots and underscores.'); saveFlag({ key: nf.key, enabled: false, rollout_pct: Math.min(100, Math.max(0, Number(nf.rollout) || 0)), segment_keys: nf.segs.split(',').map(s => s.trim()).filter(Boolean) }); setNf({ key: '', rollout: '100', segs: '' }); }}>Add flag (off)</Button></div>}
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ experiments
const EXP_TEMPLATE = JSON.stringify({ exp_key: 'featured_category_test', label: 'Feature laptops on the homepage', layer: 'home', primary_metric: 'orders', traffic_pct: 50, min_sample: 1000,
  guardrail: { metric: 'checkout_start', max_drop_pct: 15 },
  variants: [{ variant_key: 'control', is_control: true, weight: 50 }, { variant_key: 'laptops', is_control: false, weight: 50, config_overrides: { 'home.featured_category': 'laptops' } }] }, null, 2);
function Experiments({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: exps = [] } = useQuery<any[]>({ queryKey: ['ie-exps'], queryFn: async () => (await db.from('ie_experiments').select('*').order('created_at', { ascending: false })).data ?? [] });
  const [open, setOpen] = useState('');
  const { data: res = [] } = useQuery<any[]>({ queryKey: ['ie-exp-results', open], enabled: !!open, queryFn: async () => (await db.rpc('ie_experiment_results', { _exp: open })).data ?? [] });
  const [json, setJson] = useState(EXP_TEMPLATE);
  const exp = exps.find(e => e.id === open);
  const control = res.find(r => r.is_control);
  const setStatus = async (e: any, status: string) => { if (status === 'stopped' && !confirm('Stop this experiment for everyone?')) return; if (await admin('set_experiment_status', { exp_key: e.exp_key, status })) qc.invalidateQueries({ queryKey: ['ie-exps'] }); };
  const save = async () => { let e; try { e = JSON.parse(json); } catch { return toast.error('That is not valid JSON.'); } if (await admin('save_experiment', { experiment: e })) { toast.success('Saved as a draft. Start it when you are ready.'); qc.invalidateQueries({ queryKey: ['ie-exps'] }); } };
  const tone = (s: string) => (s === 'running' ? 'good' : s === 'paused' ? 'warn' : s === 'stopped' ? 'bad' : 'idle') as 'good' | 'warn' | 'bad' | 'idle';
  return (
    <div className="space-y-4">
      <Panel title="Experiments" flush>
        <ul className="divide-y divide-border">{exps.map(e => (
          <li key={e.id} className="space-y-2 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button className="text-left" onClick={() => setOpen(open === e.id ? '' : e.id)}><b>{e.label}</b> <code className="text-xs text-muted-foreground">{e.exp_key}</code> <span className="text-xs">layer {e.layer}, {e.traffic_pct}% of visitors, measures {e.primary_metric.replace('_', ' ')}</span></button>
              <div className="flex items-center gap-2"><StatusDot tone={tone(e.status)}>{e.status}</StatusDot>
                {canEdit && e.status === 'draft' && <Button size="sm" onClick={() => setStatus(e, 'running')}>Start</Button>}
                {canEdit && e.status === 'running' && <Button size="sm" variant="outline" onClick={() => setStatus(e, 'paused')}>Pause</Button>}
                {canEdit && e.status === 'paused' && <Button size="sm" onClick={() => setStatus(e, 'running')}>Resume</Button>}
                {canEdit && ['running', 'paused'].includes(e.status) && <Button size="sm" variant="outline" onClick={() => setStatus(e, 'stopped')}>Stop</Button>}</div>
            </div>
            {e.stopped_reason && <div className="text-xs text-muted-foreground">Ended: {e.stopped_reason}</div>}
            {open === e.id && (
              <table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th>Group</th><th>Visitors</th><th>Did it</th><th>Rate</th><th>Change vs control</th><th>Verdict</th></tr></thead><tbody>
                {res.map(r => { const c = control ? compare({ n: Number(control.visitors), x: Number(control.converted) }, { n: Number(r.visitors), x: Number(r.converted) }, exp?.min_sample ?? 1000) : null; const isC = r.is_control;
                  return (<tr key={r.variant_key} className="border-t border-border"><td>{r.variant_key}{isC ? ' (control)' : ''}</td><td>{fmt(Number(r.visitors))}</td><td>{fmt(Number(r.converted))}</td><td>{Number(r.visitors) ? pct(Number(r.converted) / Number(r.visitors)) : '-'}</td>
                    <td>{isC || !c || c.lift == null ? '-' : `${c.lift >= 0 ? '+' : ''}${(c.lift * 100).toFixed(1)}%`}</td>
                    <td>{isC || !c ? '-' : !c.reliable ? `Not reliable yet: ${c.reason}` : c.pValue < 0.05 ? 'Real difference (95% sure)' : 'No clear difference'}</td></tr>); })}
                {!res.length && <tr><td colSpan={6} className="py-2 text-muted-foreground">No exposures recorded yet.</td></tr>}</tbody></table>)}
          </li>))}{!exps.length && <li className="px-4 py-6 text-sm text-muted-foreground">No experiments yet.</li>}</ul>
      </Panel>
      {canEdit && <Panel title="Create or edit a draft experiment">
        <textarea className={area} rows={16} value={json} onChange={e => setJson(e.target.value)} spellCheck={false} />
        <div className="mt-2 flex items-center gap-3"><Button onClick={save}>Save draft</Button><span className="text-xs text-muted-foreground">Once started, traffic, segment and variants are locked so groups stay fair. A variant can only change values from the Config list.</span></div>
      </Panel>}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ segments
function Segments({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data: segs = [] } = useQuery<any[]>({ queryKey: ['ie-segs'], queryFn: async () => (await db.from('ie_segments').select('*').order('key')).data ?? [] });
  const { data: attrs = [] } = useQuery<any[]>({ queryKey: ['ie-attrs'], queryFn: async () => (await db.from('ie_attribute_defs').select('key, label, value_type, consent_needed').eq('is_active', true).order('key')).data ?? [] });
  const [f, setF] = useState({ key: '', label: '', condition: '{"attr": "orders_count", "eq": 0}' });
  const save = async () => { let c; try { c = JSON.parse(f.condition); } catch { return toast.error('That is not valid JSON.'); } if (await admin('save_segment', { segment: { key: f.key.trim(), label: f.label, condition: c } })) { toast.success('Saved'); qc.invalidateQueries({ queryKey: ['ie-segs'] }); } };
  return (
    <div className="space-y-4">
      <Panel title="Segments" flush><ul className="divide-y divide-border">{segs.map(s => <li key={s.key} className="px-4 py-2 text-sm"><b>{s.label}</b> <code className="text-xs text-muted-foreground">{s.key}</code><pre className="text-xs text-muted-foreground">{JSON.stringify(s.condition)}</pre></li>)}{!segs.length && <li className="px-4 py-4 text-sm text-muted-foreground">No segments yet.</li>}</ul></Panel>
      {canEdit && <Panel title="Add or change a segment">
        <div className="grid gap-2 md:grid-cols-2"><Input placeholder="key (e.g. new_buyers)" value={f.key} onChange={e => setF({ ...f, key: e.target.value })} /><Input placeholder="Name" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /></div>
        <textarea className={`${area} mt-2`} rows={4} value={f.condition} onChange={e => setF({ ...f, condition: e.target.value })} spellCheck={false} />
        <Button className="mt-2" onClick={save}>Save segment</Button>
      </Panel>}
      <Panel title={`Attributes you can use (${attrs.length})`} flush><ul className="max-h-72 divide-y divide-border overflow-auto">{attrs.map(a => <li key={a.key} className="flex justify-between px-4 py-1.5 text-xs"><span><code>{a.key}</code> {a.label}</span><span className="text-muted-foreground">{a.value_type}, needs {a.consent_needed}</span></li>)}</ul></Panel>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ ads
function Ads() {
  const [days, setDays] = useState(7);
  const { data: rep = [] } = useQuery<any[]>({ queryKey: ['ie-ad-report', days], queryFn: async () => (await db.rpc('ie_ad_report', { _days: days })).data ?? [] });
  const { data: over } = useQuery<any>({ queryKey: ['ie-ad-over', days], queryFn: async () => ((await db.rpc('ie_ad_overload', { _days: days, _per_day: 20 })).data ?? [])[0] });
  return (
    <div className="space-y-4">
      <Panel title="Sponsored placements" action={<select className="rounded border border-input bg-background px-2 py-1 text-sm" value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Period">{[1, 7, 30, 90].map(d => <option key={d} value={d}>Last {d} day{d > 1 ? 's' : ''}</option>)}</select>} flush>
        <table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="px-4 py-2">Placement</th><th>Views</th><th>Visitors</th><th>Clicks</th><th>Click rate</th></tr></thead><tbody>
          {rep.map(r => <tr key={r.placement} className="border-t border-border"><td className="px-4 py-2">{r.placement}</td><td>{fmt(Number(r.impressions))}</td><td>{fmt(Number(r.visitors))}</td><td>{fmt(Number(r.clicks))}</td><td>{r.ctr_pct}%</td></tr>)}
          {!rep.length && <tr><td colSpan={5} className="px-4 py-4 text-muted-foreground">No sponsored views in this period.</td></tr>}</tbody></table>
      </Panel>
      <Panel title="Too many ads?">
        <p className="text-sm">{over ? <><b>{fmt(Number(over.heavy_visitors))}</b> of {fmt(Number(over.all_visitors))} visitors ({over.heavy_pct}%) saw more than 20 sponsored views on a day. Most in one day: {fmt(Number(over.max_in_a_day))}.</> : 'No data.'}</p>
        <p className="mt-1 text-xs text-muted-foreground">The site does not record revenue per view (vendors pay for plans and bundles), so this shows reach, clicks and ad load, not revenue. To limit ads per page, set "ads.max_sponsored_per_page" under Config and flags.</p>
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ insights
function Insights({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  const { data: rows = [] } = useQuery<any[]>({ queryKey: ['ie-insights'], queryFn: async () => (await db.from('ie_insights').select('*').order('created_at', { ascending: false }).limit(50)).data ?? [] });
  const write = async () => { setBusy(true); try { const { data, error } = await supabase.functions.invoke('ie-insights', { body: {} }); if (error || data?.ok === false) toast.error(data?.error ?? error?.message ?? 'Could not write insights'); else toast.success(data?.note ?? `${data?.added ?? 0} new notes`); qc.invalidateQueries({ queryKey: ['ie-insights'] }); } finally { setBusy(false); } };
  const mark = async (id: string, status: string) => { const { data: u } = await supabase.auth.getUser(); const { error } = await db.from('ie_insights').update({ status, decided_by: u.user?.id, decided_at: new Date().toISOString() }).eq('id', id); if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ['ie-insights'] }); };
  return (
    <Panel title="Insights (written by AI from summary numbers)" action={canEdit && <Button size="sm" onClick={write} disabled={busy}>{busy ? 'Writing...' : 'Write new insights'}</Button>} flush>
      <ul className="divide-y divide-border">{rows.map(r => (<li key={r.id} className="space-y-1 px-4 py-3 text-sm">
        <div className="flex items-center justify-between gap-2"><b>{r.title}</b><StatusDot tone={r.status === 'accepted' ? 'good' : r.status === 'dismissed' ? 'idle' : 'warn'}>{r.status}</StatusDot></div>
        <p className="text-muted-foreground">{r.body}</p>
        {canEdit && r.status === 'proposed' && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => mark(r.id, 'accepted')}>Useful</Button><Button size="sm" variant="outline" onClick={() => mark(r.id, 'dismissed')}>Dismiss</Button></div>}
      </li>))}{!rows.length && <li className="px-4 py-6 text-sm text-muted-foreground">Nothing yet. Notes are suggestions only: they never change rules, config or experiments by themselves.</li>}</ul>
    </Panel>
  );
}

// ------------------------------------------------------------------------------------------------ logs
function Logs() {
  const { data: audit = [] } = useQuery<any[]>({ queryKey: ['ie-audit'], queryFn: async () => (await db.from('admin_audit_logs').select('at, actor_id, action, entity_type, entity_id').like('entity_type', 'ie\\_%').order('at', { ascending: false }).limit(60)).data ?? [] });
  const { data: logs = [] } = useQuery<any[]>({ queryKey: ['ie-rule-logs'], queryFn: async () => (await db.from('ie_rule_logs').select('at, config_version, winning_rules, actions').order('at', { ascending: false }).limit(30)).data ?? [] });
  return (
    <div className="space-y-4">
      <Panel title="Changes made by admins" flush><ul className="divide-y divide-border">{audit.map((a, i) => <li key={i} className="px-4 py-1.5 text-xs"><span className="text-muted-foreground">{new Date(a.at).toLocaleString()}</span> {a.action} <code>{a.entity_id}</code> <span className="text-muted-foreground">({a.entity_type})</span></li>)}{!audit.length && <li className="px-4 py-4 text-sm text-muted-foreground">No changes yet.</li>}</ul></Panel>
      <Panel title="Recent decisions (a small sample)" flush><ul className="divide-y divide-border">{logs.map((l, i) => <li key={i} className="px-4 py-1.5 text-xs"><span className="text-muted-foreground">{new Date(l.at).toLocaleString()}</span> config v{l.config_version} rules: {(l.winning_rules ?? []).join(', ') || 'none'}</li>)}{!logs.length && <li className="px-4 py-4 text-sm text-muted-foreground">No decisions recorded yet.</li>}</ul></Panel>
    </div>
  );
}
