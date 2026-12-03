import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Inline, Link, Lozenge, Spinner, Stack, Text } from '@forge/react';
import { call, pct, ErrorMessage } from './shared';

interface PageView {
  accessible: boolean;
  openDrifts: number;
  commitments: number;
  decisions: Array<{
    id: string;
    ref: string | null;
    text: string;
    status: string;
    openDrifts: Array<{ issueKey: string | null; issueUrl: string | null; confidence: number; issueQuote: string | null }>;
  }>;
}

/** Confluence byline popup: which work items drift from the decisions on this page. */
const App = () => {
  const [data, setData] = useState<PageView | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    call<PageView>('byline.get').then(setData, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!data) return <Spinner size="small" />;
  if (!data.accessible) return <Text>You don't have access to this page's DriftGuard data.</Text>;
  if (data.decisions.length === 0) {
    return <Text>No recorded decisions on this page yet. Add a Decision block (type /decision) and run a DriftGuard scan from Jira.</Text>;
  }

  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Text weight="bold">{`Governs ${data.decisions.length} decision(s)`}</Text>
        {data.openDrifts > 0 ? <Lozenge appearance="removed">{`${data.openDrifts} open drift(s)`}</Lozenge> : <Lozenge appearance="success">No drift</Lozenge>}
      </Inline>
      {data.decisions.map((d) => (
        <Stack key={d.id} space="space.050">
          <Text weight="medium">{d.ref ?? 'Decision'}{d.status === 'SUPERSEDED' ? ' (superseded)' : ''}</Text>
          <Text size="small">{d.text}</Text>
          {d.openDrifts.map((f) => (
            <Text key={`${d.id}-${f.issueKey}`} size="small">
              {'⚠ '}
              {f.issueUrl ? (
                <Link href={f.issueUrl} openNewTab>
                  {f.issueKey ?? ''}
                </Link>
              ) : (
                f.issueKey
              )}
              {` (${pct(f.confidence)}): “${f.issueQuote ?? ''}”`}
            </Text>
          ))}
        </Stack>
      ))}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
