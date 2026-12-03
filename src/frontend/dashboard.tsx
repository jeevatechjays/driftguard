import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Textfield,
  User,
  xcss,
} from '@forge/react';
import {
  ACTION_COPY,
  call,
  ConfirmModal,
  DriftCard,
  ErrorMessage,
  statusLozenge,
  SuccessMessage,
  type DecisionView,
  type FindingView,
} from './shared';

ACTION_COPY['LOAD_DEMO'] = {
  label: 'Load demo data',
  title: 'Load the Northwind demo data?',
  body: 'DriftGuard will create 8 demo work items in this project and 3 "Northwind Payments" pages in a Confluence space, as you, then run a scan. Running it again creates nothing new.',
  button: 'Load demo data',
};

ACTION_COPY['RESET_DEMO'] = {
  label: 'Reset demo',
  title: 'Reset the Northwind demo?',
  body: 'DriftGuard will move work items it created from demo commitments to Done, remove its own comments and links from the demo work items, re-activate the demo decisions and clear this project\'s findings, then scan again. Your other content is not touched and the audit log is kept.',
  button: 'Reset demo',
};

interface Dashboard {
  projectKey: string;
  stats: { decisions: number; workItems: number; openDrifts: number; orphans: number; resolvedThisWeek: number };
  drifts: FindingView[];
  orphans: FindingView[];
  decisions: DecisionView[];
  audit: Array<{ id: string; action: string; actorAccountId: string; payload: string; result: string; createdAt: string }>;
  lastScan: { at: string; durationMs: number; pagesScanned: number; workItems: number; warnings: string[] } | null;
  settings: { watchedSpaceKeys: string[]; threshold: number; demoSpaceKey: string | null };
}

const statBox = xcss({
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  padding: 'space.200',
  minWidth: '140px',
});

const Stat = ({ value, label, tone }: { value: number; label: string; tone?: 'danger' | 'warning' | 'success' }) => (
  <Box xcss={statBox}>
    <Stack space="space.050">
      <Heading as="h2">{String(value)}</Heading>
      <Inline space="space.075" alignBlock="center">
        <Text size="small">{label}</Text>
        {tone && value > 0 ? <Lozenge appearance={tone === 'danger' ? 'removed' : tone === 'warning' ? 'moved' : 'success'}>{tone === 'success' ? 'good' : 'needs review'}</Lozenge> : null}
      </Inline>
    </Stack>
  </Box>
);

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

const auditDetails = (payload: string): string => {
  try {
    const p = JSON.parse(payload) as Record<string, unknown>;
    return ['issueKey', 'decisionRef', 'commentId', 'note', 'via']
      .filter((k) => p[k])
      .map((k) => `${k}: ${String(p[k])}`)
      .concat(Array.isArray(p['created']) ? [`created: ${(p['created'] as string[]).join(', ') || 'nothing new'}`] : [])
      .join(' · ');
  } catch {
    return '';
  }
};

const App = () => {
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState('');
  const [pending, setPending] = useState<{ f: FindingView | null; action: string } | null>(null);
  const [spaces, setSpaces] = useState('');
  const [threshold, setThreshold] = useState('');

  const load = async () => {
    try {
      const d = await call<Dashboard>('dashboard.get');
      setData(d);
      setSpaces(d.settings.watchedSpaceKeys.join(', '));
      setThreshold(String(d.settings.threshold));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const scan = async () => {
    setBusy('Scanning Confluence decisions and Jira work items…');
    setError('');
    setSuccess('');
    try {
      const s = await call<{ drifts: number; orphans: number; decisions: number; workItems: number; durationMs: number }>('dashboard.scan');
      setSuccess(`Scan complete: ${s.decisions} decisions × ${s.workItems} work items → ${s.drifts} drift(s), ${s.orphans} orphaned commitment(s) in ${(s.durationMs / 1000).toFixed(1)} s.`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  if (!data && !error) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner />
        <Text>Loading DriftGuard…</Text>
      </Inline>
    );
  }

  const openDrifts = data?.drifts.filter((f) => f.status === 'OPEN') ?? [];
  const closedDrifts = data?.drifts.filter((f) => f.status !== 'OPEN') ?? [];
  const isEmpty = !!data && data.decisions.length === 0 && !data.lastScan;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Text color="color.text.subtle">Decisions recorded in Confluence vs. work planned in Jira — with evidence. Nothing changes without your approval.</Text>
        <Inline space="space.100">
          {data?.settings.demoSpaceKey ? (
            <Button appearance="subtle" onClick={() => setPending({ f: null, action: 'RESET_DEMO' })} isDisabled={!!busy}>
              Reset demo
            </Button>
          ) : null}
          <Button onClick={() => setPending({ f: null, action: 'LOAD_DEMO' })} isDisabled={!!busy}>
            Load demo data
          </Button>
          <Button appearance="primary" onClick={scan} isDisabled={!!busy}>
            Run scan
          </Button>
        </Inline>
      </Inline>

      {busy ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>{busy}</Text>
        </Inline>
      ) : null}
      <ErrorMessage error={error} />
      <SuccessMessage text={success} />
      {data?.lastScan?.warnings?.length ? (
        <SectionMessage appearance="warning" title="Last scan notes">
          {data.lastScan.warnings.map((w) => (
            <Text key={w}>{w}</Text>
          ))}
        </SectionMessage>
      ) : null}

      {isEmpty ? (
        <EmptyState
          header="No decisions tracked yet"
          description="Run a scan to read decision blocks and action items from Confluence, or load the Northwind demo data to see DriftGuard in action."
          primaryAction={
            <Button appearance="primary" onClick={() => setPending({ f: null, action: 'LOAD_DEMO' })}>
              Load demo data
            </Button>
          }
          secondaryAction={<Button onClick={scan}>Run scan</Button>}
        />
      ) : null}

      {data && !isEmpty ? (
        <>
          <Inline space="space.150" shouldWrap>
            <Stat value={data.stats.decisions} label="Decisions tracked" />
            <Stat value={data.stats.workItems} label="Work items scanned" />
            <Stat value={data.stats.openDrifts} label="Open drifts" tone="danger" />
            <Stat value={data.stats.orphans} label="Orphaned commitments" tone="warning" />
            <Stat value={data.stats.resolvedThisWeek} label="Resolved this week" tone="success" />
          </Inline>
          {data.lastScan ? (
            <Text size="small" color="color.text.subtlest">
              Last scan {when(data.lastScan.at)} · {data.lastScan.pagesScanned} pages · {data.lastScan.workItems} work items · {(data.lastScan.durationMs / 1000).toFixed(1)} s
            </Text>
          ) : null}

          <Tabs id="driftguard-tabs">
            <TabList>
              <Tab>{`Drifts (${openDrifts.length})`}</Tab>
              <Tab>{`Orphaned commitments (${data.stats.orphans})`}</Tab>
              <Tab>{`Decisions (${data.decisions.length})`}</Tab>
              <Tab>Audit log</Tab>
              <Tab>Settings</Tab>
            </TabList>

            <TabPanel>
              <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                <Stack space="space.200">
                  {openDrifts.length === 0 ? <Text>No open drifts. Work in this project matches every recorded decision.</Text> : null}
                  {openDrifts.map((f) => (
                    <DriftCard key={f.id} f={f} showIssue onAction={(finding, action) => setPending({ f: finding, action })} />
                  ))}
                  {closedDrifts.length > 0 ? (
                    <DynamicTable
                      caption="Resolved and dismissed"
                      head={{ cells: [{ key: 'i', content: 'Work item' }, { key: 'd', content: 'Decision' }, { key: 's', content: 'Status' }] }}
                      rows={closedDrifts.map((f) => ({
                        key: f.id,
                        cells: [
                          { key: 'i', content: f.issueKey ?? '' },
                          { key: 'd', content: f.decision?.ref ?? f.decision?.pageTitle ?? '' },
                          { key: 's', content: statusLozenge(f.status) },
                        ],
                      }))}
                    />
                  ) : null}
                </Stack>
              </Box>
            </TabPanel>

            <TabPanel>
              <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                <DynamicTable
                  emptyView={<Text>No orphaned commitments — every assigned, dated action item has a work item.</Text>}
                  head={{
                    cells: [
                      { key: 'c', content: 'Commitment' },
                      { key: 'o', content: 'Owner' },
                      { key: 'due', content: 'Due' },
                      { key: 'p', content: 'Source page' },
                      { key: 's', content: 'Status' },
                      { key: 'a', content: '' },
                    ],
                  }}
                  rows={data.orphans.map((f) => ({
                    key: f.id,
                    cells: [
                      { key: 'c', content: <Text>{f.commitment?.text ?? f.issueQuote ?? ''}</Text> },
                      { key: 'o', content: f.commitment?.assigneeAccountId ? <User accountId={f.commitment.assigneeAccountId} /> : '—' },
                      { key: 'due', content: f.commitment?.dueDate ?? '—' },
                      {
                        key: 'p',
                        content: f.commitment?.pageUrl ? (
                          <Link href={f.commitment.pageUrl} openNewTab>
                            {f.commitment.pageTitle}
                          </Link>
                        ) : (
                          f.commitment?.pageTitle ?? ''
                        ),
                      },
                      { key: 's', content: statusLozenge(f.status) },
                      {
                        key: 'a',
                        content:
                          f.status === 'OPEN' ? (
                            <Button appearance="primary" onClick={() => setPending({ f, action: 'CREATE_TICKET' })}>
                              Create ticket
                            </Button>
                          ) : (
                            ''
                          ),
                      },
                    ],
                  }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                <DynamicTable
                  emptyView={<Text>No decisions found yet. Add a Decision block to a Confluence page and run a scan.</Text>}
                  head={{ cells: [{ key: 'r', content: 'Ref' }, { key: 't', content: 'Decision' }, { key: 'p', content: 'Page' }, { key: 's', content: 'Status' }] }}
                  rows={data.decisions.map((d) => ({
                    key: d.id,
                    cells: [
                      { key: 'r', content: d.ref ?? '—' },
                      { key: 't', content: <Text>{d.text}</Text> },
                      {
                        key: 'p',
                        content: d.pageUrl ? (
                          <Link href={d.pageUrl} openNewTab>
                            {d.pageTitle}
                          </Link>
                        ) : (
                          d.pageTitle
                        ),
                      },
                      { key: 's', content: d.status === 'ACTIVE' ? <Lozenge appearance="success">Active</Lozenge> : <Lozenge>Superseded</Lozenge> },
                    ],
                  }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                <DynamicTable
                  emptyView={<Text>No actions yet. Every approved change will be recorded here.</Text>}
                  head={{ cells: [{ key: 'w', content: 'When' }, { key: 'a', content: 'Action' }, { key: 'u', content: 'By' }, { key: 'r', content: 'Result' }, { key: 'd', content: 'Details' }] }}
                  rows={data.audit.map((a) => ({
                    key: a.id,
                    cells: [
                      { key: 'w', content: when(a.createdAt) },
                      { key: 'a', content: a.action },
                      { key: 'u', content: a.actorAccountId && a.actorAccountId !== 'unknown' ? <User accountId={a.actorAccountId} /> : '—' },
                      { key: 'r', content: a.result === 'SUCCESS' ? <Lozenge appearance="success">Success</Lozenge> : <Lozenge appearance="removed">{a.result}</Lozenge> },
                      { key: 'd', content: <Text size="small">{auditDetails(a.payload)}</Text> },
                    ],
                  }))}
                />
              </Box>
            </TabPanel>

            <TabPanel>
              <Box xcss={xcss({ paddingTop: 'space.200', maxWidth: '520px' })}>
                <Stack space="space.200">
                  <Stack space="space.050">
                    <Text weight="medium">Confluence spaces to watch</Text>
                    <Textfield name="spaces" placeholder="e.g. ENG, PAY (empty = all global spaces, up to 10)" value={spaces} onChange={(e) => setSpaces(e.target.value)} />
                  </Stack>
                  <Stack space="space.050">
                    <Text weight="medium">Minimum confidence for a drift (0.5 – 0.99)</Text>
                    <Textfield name="threshold" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
                  </Stack>
                  <Text size="small" color="color.text.subtle">
                    Judge: deterministic rules (no LLM needed). Every finding must quote both the decision and the work item exactly.
                  </Text>
                  <Inline>
                    <Button
                      appearance="primary"
                      onClick={async () => {
                        setError('');
                        try {
                          await call('settings.save', { watchedSpaceKeys: spaces, threshold });
                          setSuccess('Settings saved. Run a scan to apply them.');
                          await load();
                        } catch (e) {
                          setError(e instanceof Error ? e.message : String(e));
                        }
                      }}
                    >
                      Save settings
                    </Button>
                  </Inline>
                </Stack>
              </Box>
            </TabPanel>
          </Tabs>
        </>
      ) : null}

      <ConfirmModal
        action={pending?.action ?? null}
        context={
          pending?.f
            ? pending.f.type === 'DRIFT'
              ? `${pending.f.issueKey} ↔ ${pending.f.decision?.ref ?? pending.f.decision?.pageTitle ?? 'decision'}`
              : pending.f.commitment?.text ?? undefined
            : data
              ? `Project ${data.projectKey}`
              : undefined
        }
        withNote={pending?.action === 'COMMENT'}
        onCancel={() => setPending(null)}
        onConfirm={async (note) => {
          if (!pending) return;
          if (pending.action === 'RESET_DEMO') {
            setPending(null);
            setBusy('Resetting the Northwind demo and scanning…');
            setError('');
            try {
              const r = await call<{ reset: { closedTickets: string[]; removedComments: number; removedLinks: number; warnings: string[] }; scan: { drifts: number; orphans: number } }>('dashboard.resetDemo', { confirmed: true });
              setSuccess(
                `Demo reset: closed ${r.reset.closedTickets.length} demo ticket(s), ${r.reset.removedComments} comment(s), ${r.reset.removedLinks} link(s). Scan found ${r.scan.drifts} drift(s) and ${r.scan.orphans} orphaned commitment(s).` + (r.reset.warnings.length ? ` Notes: ${r.reset.warnings.join('; ')}` : ''),
              );
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy('');
            }
            return;
          }
          if (pending.action === 'LOAD_DEMO') {
            setPending(null);
            setBusy('Creating Northwind demo work items and pages, then scanning…');
            setError('');
            try {
              const r = await call<{ seeded: { issues: Array<{ created: boolean }>; pages: Array<{ created: boolean }>; spaceKey: string; spaceName: string }; scan: { drifts: number; orphans: number } }>('dashboard.seed');
              const ni = r.seeded.issues.filter((i) => i.created).length;
              const np = r.seeded.pages.filter((p) => p.created).length;
              setSuccess(`Demo data ready in Confluence space "${r.seeded.spaceName}": ${ni} new work item(s), ${np} new page(s). Scan found ${r.scan.drifts} drift(s) and ${r.scan.orphans} orphaned commitment(s).`);
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setBusy('');
            }
            return;
          }
          const f = pending.f;
          if (!f) return;
          if (pending.action === 'CREATE_TICKET') {
            const r = await call<{ message: string; issueKey: string; auditId: string }>('commitment.ticket', { findingId: f.id, confirmed: true });
            setSuccess(`${r.message} (audit ${r.auditId})`);
          } else {
            const r = await call<{ message: string; auditId: string }>('finding.resolve', { findingId: f.id, action: pending.action, note: note || undefined, confirmed: true });
            setSuccess(`${r.message} (audit ${r.auditId})`);
          }
          setPending(null);
          await load();
        }}
      />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
