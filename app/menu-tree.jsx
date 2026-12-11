'use client';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ChevronRight, CornerDownRight, ListTree, SendHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildMenuTree, filterMenuTree, filterTaxonomy, menuDepth, policyLink, verificationNames, withMenuTree } from '../lib/domain.mjs';
import { AutoGrid, DisclosureCard, Empty, LANGUAGE_OPTIONS, Mono, Notice, PLATFORM_OPTIONS, Panel, ReloadButton, platformName } from './ui.jsx';

const evidenceNames = { text: 'Cukup dari teks', media: 'Perlu melihat media', external: 'Perlu verifikasi eksternal', context: 'Perlu konteks tambahan' };
const evidenceVariants = { text: 'success', media: 'warning', external: 'warning', context: 'info' };
const plural = (n, word) => `${n} ${word}`;

function RuleCard({ rule }) {
  const source = policyLink(rule.policy_source_url);
  return <div className="rule-card">
    <HStack gap={2} vAlign="center" wrap="wrap" justify="between">
      <Text weight="semibold">{rule.label}</Text>
      <Badge variant={evidenceVariants[rule.evidence_requirement] || 'neutral'} label={evidenceNames[rule.evidence_requirement] || rule.evidence_requirement || '—'} />
    </HStack>
    <Text as="p" color="secondary">{rule.detail}</Text>
    <HStack gap={3} wrap="wrap" vAlign="center">
      <Text type="supporting">{rule.policy_category}</Text>
      <Text type="supporting"><Mono>{rule.id}</Mono></Text>
      {source && <Link href={source} isExternalLink>Sumber kebijakan</Link>}
    </HStack>
  </div>;
}

/** Satu simpul menu pelaporan; anak-anaknya (tingkat berikutnya) bersarang di dalamnya tanpa batas kedalaman. */
function MenuNode({ node, signal, forceOpen }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (signal.mode) setOpen(signal.mode === 'open'); }, [signal.n]);
  const isOpen = forceOpen || open;
  const hasBody = node.children.length > 0 || node.rules.length > 0 || node.reporter_choice || node.children_unverified || node.note;
  const nodeSource = policyLink(node.source_url);
  return <li className={'menu-node level-' + Math.min(node.level, 6)}>
    <button type="button" className="menu-node-head" aria-expanded={isOpen} disabled={!hasBody} onClick={() => setOpen(!open)}>
      <ChevronRight size={16} className={'menu-chevron' + (isOpen ? ' is-open' : '')} aria-hidden />
      <span className="menu-node-label">{node.label}</span>
      <span className="menu-node-badges">
        <Badge variant="neutral" label={'Tingkat ' + node.level} />
        {node.children.length > 0 && <Badge variant="info" label={plural(node.children.length, 'sub-menu')} />}
        {node.ruleCount > 0 && <Badge variant="accent" label={plural(node.ruleCount, 'aturan')} />}
        {node.verification && <Badge variant={node.verification === 'user_screenshot_verified' || node.verification === 'user_sheet_verified' || node.verification === 'official_help_documented' ? 'success' : 'warning'} label={verificationNames[node.verification] || node.verification} />}
        {node.reference && <Badge variant="info" label="Rute referensi" />}
        {node.noSubmenu && <Badge variant="neutral" label="Tanpa submenu" />}
        {node.submit && <Badge variant="success" label="Kirim laporan" />}
        {node.reporter_choice && <Badge variant="warning" label="Dipilih pelapor" />}
        {node.children_unverified && <Badge variant="warning" label="Sub-menu belum diketahui" />}
      </span>
    </button>
    {isOpen && hasBody && <div className="menu-node-body">
      {node.note && <Text as="p" type="supporting">{node.note}{nodeSource && <> <Link href={nodeSource} isExternalLink>Sumber</Link></>}</Text>}
      {node.reporter_choice && <Notice kind="info">Pilihan di bawah ditentukan oleh pelapor (siapa yang dilaporkan), bukan oleh isi teks.</Notice>}
      {node.children_unverified && <Notice kind="warning">Sub-menu pada pilihan ini belum ada di sumber (screenshot). Lanjutkan di alur laporan platform.</Notice>}
      {node.rules.length > 0 && <VStack gap={2}>
        <Text type="label" color="secondary">Aturan kebijakan pada langkah ini</Text>
        <AutoGrid minWidth={280} gap={2}>{node.rules.map(rule => <RuleCard key={rule.id} rule={rule} />)}</AutoGrid>
      </VStack>}
      {node.children.length > 0 && <MenuList nodes={node.children} signal={signal} forceOpen={forceOpen} />}
    </div>}
  </li>;
}

function MenuList({ nodes, signal, forceOpen }) {
  return <ul className="menu-tree">{nodes.map(node => <MenuNode key={node.id} node={node} signal={signal} forceOpen={forceOpen} />)}</ul>;
}

function Stat({ value, label }) {
  return <div className="stat"><span className="stat-value">{value}</span><span className="stat-label">{label}</span></div>;
}

/** Katalog platform dengan menu pelaporan bertingkat (Facebook): pohon menu + daftar kategori kebijakan. */
export function MenuTreeTaxonomy({ taxonomy: source, reload }) {
  const taxonomy = useMemo(() => withMenuTree(source), [source]);
  const [query, setQuery] = useState(''), [view, setView] = useState('tree'), [signal, setSignal] = useState({ mode: '', n: 0 });
  const platform = taxonomy.platform, name = platformName(platform);
  const { tree, unmapped } = useMemo(() => buildMenuTree(taxonomy), [taxonomy]);
  const shown = useMemo(() => filterMenuTree(tree, query), [tree, query]);
  const categories = taxonomy.categories || [];
  const filteredCategories = filterTaxonomy(categories, query);
  const searching = Boolean(query.trim());
  const ruleTotal = categories.reduce((sum, c) => sum + c.subcategories.length, 0);
  const shownUnmapped = unmapped.filter(r => !searching || [r.label, r.id, r.detail].some(x => String(x).toLowerCase().includes(query.trim().toLowerCase())));
  return <Panel title={`Taksonomi ${name}`}
    description={`${categories.length} kategori kebijakan · ${ruleTotal} aturan · ${taxonomy.report_menu?.version || taxonomy.version}`}
    actions={<ReloadButton onClick={() => reload()} />}>
    <div className="platform-hero" data-platform={platform}>
      <VStack gap={3}>
        <HStack gap={3} wrap="wrap" vAlign="center" justify="between">
          <SegmentedControl label="Platform" size="sm" value={platform} onChange={value => reload(taxonomy.language || 'id', value)}>
            {PLATFORM_OPTIONS.map(o => <SegmentedControlItem key={o.value} value={o.value} label={o.label} />)}
          </SegmentedControl>
          <SegmentedControl label="Bahasa" size="sm" value={taxonomy.language || 'id'} onChange={value => reload(value, platform)}>
            {LANGUAGE_OPTIONS.map(o => <SegmentedControlItem key={o.value} value={o.value} label={o.value === 'id' ? 'Indonesia' : 'English'} />)}
          </SegmentedControl>
        </HStack>
        <div className="stat-row">
          <Stat value={tree.length} label="menu utama" />
          <Stat value={menuDepth(tree)} label="tingkat terdalam" />
          <Stat value={ruleTotal - unmapped.length} label="aturan punya jalur" />
          <Stat value={unmapped.length} label="belum punya jalur" />
        </div>
      </VStack>
    </div>
    {taxonomy.report_menu?.complete === false && <Notice kind="warning">Menu pelaporan {name} baru sebagian (sumber: {platform === 'x' ? 'screenshot' : 'sheet'} yang diberikan, {taxonomy.report_menu.checked_at}). Aturan yang belum punya jalur tetap bisa terdeteksi, tetapi tanpa jalur menu.</Notice>}
    <HStack gap={3} wrap="wrap" vAlign="end">
      <div className="grow"><TextInput label="Cari menu, sub-menu, atau aturan" type="search" startIcon="search" hasClear placeholder="Contoh: Drugs, bullying, atau ID aturan" value={query} onChange={setQuery} /></div>
      <SegmentedControl label="Tampilan" size="sm" value={view} onChange={setView}>
        <SegmentedControlItem value="tree" label="Pohon menu" />
        <SegmentedControlItem value="policy" label="Kategori kebijakan" />
      </SegmentedControl>
    </HStack>
    {view === 'tree' ? <VStack gap={4}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button size="sm" variant="secondary" icon={<ListTree size={16} />} label="Buka semua" onClick={() => setSignal({ mode: 'open', n: signal.n + 1 })} />
        <Button size="sm" variant="secondary" label="Tutup semua" onClick={() => setSignal({ mode: 'close', n: signal.n + 1 })} />
        <Text type="supporting"><SendHorizontal size={12} className="inline-icon" aria-hidden /> = langkah terakhir (kirim laporan) · <CornerDownRight size={12} className="inline-icon" aria-hidden /> tiap tingkat menjorok ke dalam</Text>
      </HStack>
      {shown.length ? <MenuList nodes={shown} signal={signal} forceOpen={searching} /> : <Empty title="Tidak ada menu yang cocok dengan pencarian." />}
      {shownUnmapped.length > 0 && <DisclosureCard title="Aturan yang belum punya jalur menu" meta={`${shownUnmapped.length} aturan · menu laporan untuk aturan ini belum tersedia`} defaultIsOpen={searching}>
        <AutoGrid minWidth={280} gap={2}>{shownUnmapped.map(rule => <RuleCard key={rule.id} rule={rule} />)}</AutoGrid>
      </DisclosureCard>}
    </VStack> : <VStack gap={3}>
      {filteredCategories.map(category => {
        const source = policyLink(category.source_url);
        return <DisclosureCard key={category.id + (searching ? ':s' : '')} defaultIsOpen={searching} title={category.label} meta={`${category.subcategories.length} aturan · ${category.policy_title || ''}`}>
          {category.source_topics?.length > 0 && <Text as="p"><Text weight="semibold">Topik dalam sumber {name}:</Text> {category.source_topics.map(t => t.label).join(' · ')}</Text>}
          {category.exceptions && <Text as="p"><Text weight="semibold">Konteks & pengecualian:</Text> {category.exceptions}</Text>}
          {source && <HStack><Link href={source} isExternalLink>Baca sumber kebijakan</Link></HStack>}
          <AutoGrid minWidth={280} gap={2}>{category.subcategories.map(rule => <RuleCard key={rule.id} rule={{ ...rule, policy_category: category.label, policy_source_url: rule.source_url || category.source_url }} />)}</AutoGrid>
        </DisclosureCard>;
      })}
      {!filteredCategories.length && <Empty title="Tidak ada kategori yang cocok dengan pencarian." />}
    </VStack>}
  </Panel>;
}
