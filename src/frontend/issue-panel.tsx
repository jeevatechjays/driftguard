import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Inline, Lozenge, Spinner, Stack, Text } from '@forge/react';
import {
  call,
  ConfirmModal,
  DecisionLink,
  DriftCard,
  ErrorMessage,
  SuccessMessage,
  type DecisionView,
  type FindingView,
} from './shared';

interface IssueView {
  issueKey: string;
  open: FindingView[];
  closed: FindingView[];
  governedBy: Array<{ decision: DecisionView; score: number; reasons: string[] }>;
}

const App = () => {
  const [data, setData] = useState<IssueView | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState<{ f: FindingView; action: string } | null>(null);

  const load = async () => {
    setError('');
    try {
      setData(await call<IssueView>('issue.get'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (!data && !error) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text>Checking this work item against recorded decisions…</Text>
      </Inline>
    );
  }

  const open = data?.open ?? [];
  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Text weight="bold">Decision check</Text>
        {open.length > 0 ? (
          <Lozenge appearance="removed" isBold>
            {open.length === 1 ? '1 possible conflict' : `${open.length} possible conflicts`}
          </Lozenge>
        ) : (
          <Lozenge appearance="success" isBold>
            Clear
          </Lozenge>
        )}
      </Inline>

      <ErrorMessage error={error} />
      <SuccessMessage text={success} />

      {open.map((f) => (
        <DriftCard key={f.id} f={f} onAction={(finding, action) => setPending({ f: finding, action })} />
      ))}

      {open.length === 0 && data ? (
        data.governedBy.length > 0 ? (
          <Stack space="space.100">
            <Text>No conflicts found. Decisions that apply to this work item:</Text>
            {data.governedBy.map((g) => (
              <Stack key={g.decision.id} space="space.025">
                <DecisionLink d={g.decision} />
                <Text size="small" color="color.text.subtle">
                  {g.decision.text}
                </Text>
              </Stack>
            ))}
          </Stack>
        ) : (
          <Text color="color.text.subtle">No recorded decisions apply to this work item.</Text>
        )
      ) : null}

      {data && data.closed.length > 0 ? (
        <Text size="small" color="color.text.subtlest">
          {data.closed.length} earlier finding(s) resolved or dismissed — see the DriftGuard audit log on the project page.
        </Text>
      ) : null}

      <Text size="small" color="color.text.subtlest">
        DriftGuard never changes anything without your confirmation.
      </Text>

      <ConfirmModal
        action={pending?.action ?? null}
        context={pending ? `${pending.f.decision?.ref ?? 'Decision'} — ${pending.f.decision?.pageTitle ?? ''}` : undefined}
        withNote={pending?.action === 'COMMENT'}
        onCancel={() => setPending(null)}
        onConfirm={async (note) => {
          if (!pending) return;
          const r = await call<{ message: string; auditId: string }>('finding.resolve', {
            findingId: pending.f.id,
            action: pending.action,
            note: note || undefined,
            confirmed: true,
          });
          setPending(null);
          setSuccess(`${r.message} (audit ${r.auditId})`);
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
