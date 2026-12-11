import { z } from 'zod';

export const submissionSchema = z.object({
  platform: z.enum(['x', 'facebook']), language: z.enum(['id','en']).optional(), content: z.string().trim().min(1).max(8000),
  context: z.string().max(3000).default(''), context_key: z.string().max(200).default(''),
  external_reference_id: z.string().max(200).nullable().optional(),
}).strict();
export const decisionSchema = z.object({
  expected_revision: z.number().int().min(1), pelanggaran: z.boolean(),
  rule_ids: z.array(z.string()).max(8), rationale: z.string().trim().min(5).max(2000),
  verification_notes: z.string().max(3000).default(''),
  evidence_basis: z.enum(['text_only', 'external_evidence']).default('external_evidence'),
  reuse: z.enum(['none', 'exact', 'similar']).default('exact'),
  valid_for_hours: z.number().int().min(1).max(2160).default(24),
}).strict().superRefine((v, ctx) => {
  if (v.pelanggaran !== Boolean(v.rule_ids.length)) ctx.addIssue({ code: 'custom', message: 'Pelanggaran wajib memiliki rules; nonpelanggaran wajib tanpa rules.' });
  if (new Set(v.rule_ids).size !== v.rule_ids.length) ctx.addIssue({ code: 'custom', message: 'Rule tidak boleh duplikat.' });
  if (v.evidence_basis !== 'text_only' && v.verification_notes.trim().length < 5) ctx.addIssue({ code: 'custom', message: 'Catatan verifikasi bukti eksternal wajib diisi.' });
});
export const roleRank = { operator: 0, reviewer: 1, admin: 2 };
export function hasRole(user, role) { return user && roleRank[user.role] >= roleRank[role]; }
export function stateOf(c) {
  if (c?.status === 'completed' && c.result && typeof c.result.pelanggaran === 'boolean') return c.result.pelanggaran ? 'violation' : 'no_violation';
  if (c?.status === 'completed') return 'invalid';
  return ['pending_review', 'processing', 'failed'].includes(c?.status) ? c.status : 'invalid';
}
export function policyLink(url) { try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; } }
export function knowledgeState(item, now = Date.now()) { return item.state === 'revoked' ? 'revoked' : item.expires * 1000 <= now ? 'expired' : item.state; }
export function routePolicy(path, method) {
  if (path === '/taxonomy' && method === 'GET') return 'operator';
  if (/^\/classifications(?:\/[a-zA-Z0-9-]+)?$/.test(path) && ['GET', 'POST'].includes(method)) return 'operator';
  if (/^\/reviews(?:\/[a-zA-Z0-9-]+)?$/.test(path) && method === 'GET') return 'reviewer';
  if (/^\/reviews\/[a-zA-Z0-9-]+\/decision$/.test(path) && method === 'POST') return 'reviewer';
  if (/^\/queue\/(summary|jobs)$/.test(path) && method === 'GET') return 'reviewer';
  if (path === '/knowledge' && method === 'GET') return 'reviewer';
  if (/^\/knowledge\/[a-zA-Z0-9-]+\/(revoke|reindex)$/.test(path) && method === 'POST') return 'admin';
  return null;
}

// Keep all rules when the category itself matches; otherwise show matching rules.
export function filterTaxonomy(categories, query) {
  const term = query.trim().toLocaleLowerCase('id-ID');
  if (!term) return categories;
  const matches = (...values) => values.some(value => typeof value === 'string' && value.toLocaleLowerCase('id-ID').includes(term));
  return categories.flatMap(category => {
    if (matches(category.label, category.id, category.policy_title, category.exceptions)) return [category];
    const subcategories = category.subcategories.filter(rule => matches(rule.label, rule.id, rule.detail));
    return subcategories.length ? [{ ...category, subcategories }] : [];
  });
}

// ---- Classification queue (NarasiAhli jobs) -----------------------------------------
export const jobStatusNames = { queued: 'Menunggu', processing: 'Diproses', completed: 'Selesai', failed: 'Gagal', cancelled: 'Dibatalkan' };
export const jobStatusVariants = { queued: 'neutral', processing: 'info', completed: 'success', failed: 'error', cancelled: 'neutral' };
export function formatWait(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s} dtk`;
  if (s < 3600) return `${Math.floor(s / 60)} mnt ${s % 60} dtk`;
  return `${Math.floor(s / 3600)} jam ${Math.floor((s % 3600) / 60)} mnt`;
}
// Quiet by default; warn only on signals that a person can act on.
export function queueHealth(summary, now = Date.now()) {
  const counts = summary?.counts || {};
  const age = summary?.oldest_queued_age_seconds;
  const open = (counts.queued || 0) + (counts.processing || 0), max = summary?.limits?.max_pending;
  if (Number.isFinite(age) && age > 300) return { kind: 'warning', text: `Job tertua menunggu ${formatWait(age)}. Worker mungkin berhenti atau model sedang sibuk.` };
  if (max && open >= max * 0.8) return { kind: 'warning', text: `Antrean hampir penuh (${open} dari batas ${max} job aktif). Pengiriman baru akan ditolak saat penuh.` };
  return null;
}

// Whitelists: the browser only ever sees queue metadata, never submitted text, results or callback URLs.
const pick = (source, keys) => Object.fromEntries(keys.map(key => [key, source?.[key] ?? null]));
export function publicQueueSummary(data) {
  const counts = Object.fromEntries(Object.keys(jobStatusNames).map(key => [key, Number.isFinite(data?.counts?.[key]) ? data.counts[key] : 0]));
  return { counts, ...pick(data, ['retrying_jobs', 'oldest_queued_at', 'oldest_queued_age_seconds', 'generated_at']), limits: pick(data?.limits, ['max_pending', 'max_attempts', 'retention_days']) };
}
export function publicQueueJob(job) {
  return { ...pick(job, ['job_id', 'status', 'external_reference_id', 'attempts', 'created_at', 'started_at', 'completed_at', 'expires_at']),
    error: job?.error && typeof job.error === 'object' ? pick(job.error, ['code', 'message', 'retryable']) : null };
}

// Report UI labels and policy rules are separate catalogues. Do not translate
// English menu labels or pretend policy detail names are X submenu names.
export function reportMenuGroups(taxonomy) {
  const rules = new Map((taxonomy?.categories || []).flatMap(c => c.subcategories.map(r => [r.id, { ...r, policy_category: c.label, policy_source_url: r.source_url || c.source_url }])));
  const used = new Set();
  const verified = [], documented = [];
  for (const category of taxonomy?.report_menu?.categories || []) {
    const subcategories = (category.rule_ids || []).flatMap(id => { const rule = rules.get(id); if (!rule) return []; used.add(id); return [rule]; });
    const group = { ...category, subcategories };
    (category.verification === 'user_screenshot_verified' ? verified : documented).push(group);
  }
  return { verified, documented, unmapped: [...rules.values()].filter(r => !used.has(r.id)) };
}

// ── Nested report menu (tree) ─────────────────────────────────────────────────────────────────
// A menu node is { id, label, rule_ids?, children?, submit?, reporter_choice?, children_unverified? }.
// Depth is not limited: every helper recurses.
export function isTreeMenu(taxonomy) { return taxonomy?.report_menu?.kind === 'tree' && Array.isArray(taxonomy.report_menu.tree); }

export function menuRuleIndex(taxonomy) {
  return new Map((taxonomy?.categories || []).flatMap(c => c.subcategories.map(r => [r.id, { ...r, policy_category: c.label, policy_source_url: r.source_url || c.source_url }])));
}

/** Decorate each node with its own rules, level (1-based), number of rules in its subtree and number of descendants. */
export function buildMenuTree(taxonomy) {
  const rules = menuRuleIndex(taxonomy);
  const walk = (nodes, level) => (nodes || []).map(node => {
    const children = walk(node.children, level + 1);
    const own = (node.rule_ids || []).flatMap(id => rules.has(id) ? [rules.get(id)] : []);
    return { ...node, level, rules: own, children, ruleCount: own.length + children.reduce((n, c) => n + c.ruleCount, 0), nodeCount: children.reduce((n, c) => n + 1 + c.nodeCount, 0) };
  });
  const tree = walk(taxonomy?.report_menu?.tree, 1);
  const placed = new Set();
  const collect = nodes => nodes.forEach(n => { n.rules.forEach(r => placed.add(r.id)); collect(n.children); });
  collect(tree);
  return { tree, unmapped: [...rules.values()].filter(r => !placed.has(r.id)) };
}

export function menuDepth(tree) { return tree.reduce((deepest, node) => Math.max(deepest, node.level, menuDepth(node.children)), 0); }

/** Keep a node when it, a descendant or one of its rules matches. A matching node keeps its whole subtree. */
export function filterMenuTree(tree, query) {
  const term = query.trim().toLocaleLowerCase('id-ID');
  if (!term) return tree;
  const has = (...values) => values.some(value => typeof value === 'string' && value.toLocaleLowerCase('id-ID').includes(term));
  const prune = nodes => nodes.flatMap(node => {
    if (has(node.label, node.id)) return [node];
    const children = prune(node.children);
    const rules = node.rules.filter(rule => has(rule.label, rule.id, rule.detail));
    return children.length || rules.length ? [{ ...node, children, rules }] : [];
  });
  return prune(tree);
}

// ── Same tree for platforms whose menu is a flat list of options with submenus (X) ─────────────
export const verificationNames = {
  user_screenshot_verified: 'Terverifikasi screenshot', user_sheet_verified: 'Sesuai sheet pengguna',
  official_help_documented: 'Dokumentasi resmi', client_documented_not_live_verified: 'Dokumentasi client · belum diverifikasi live',
};

/** Return a taxonomy whose report_menu is a tree, converting the option → submenu list used for X. Trees pass through. */
export function withMenuTree(taxonomy) {
  if (!taxonomy || isTreeMenu(taxonomy) || !Array.isArray(taxonomy.report_menu?.categories)) return taxonomy;
  const menu = taxonomy.report_menu;
  const node = (item, extra = {}) => ({ id: item.id, label: item.label, verification: item.verification, note: item.note, source_url: item.source_url, ...extra });
  const tree = menu.categories.map(category => {
    const submenus = (category.submenus || []).map(sub => node(sub, { rule_ids: sub.rule_ids || [], note: sub.note }));
    const references = (category.reference_routes || []).map(route => node(route, { rule_ids: route.rule_ids || [], reference: true }));
    const children = [...submenus, ...references];
    const inChildren = new Set(children.flatMap(child => child.rule_ids));
    const note = category.submenu_state === 'none_reported'
      ? 'Tidak ada submenu tambahan menurut pengujian pengguna pada alur ini; langkah berikutnya dapat berbeda menurut akun atau wilayah.'
      : category.submenu_note;
    return node(category, { rule_ids: (category.rule_ids || []).filter(id => !inChildren.has(id)), children, note, noSubmenu: category.submenu_state === 'none_reported' });
  });
  return { ...taxonomy, report_menu: { ...menu, kind: 'tree', tree } };
}
