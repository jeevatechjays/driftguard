import React, { useState } from 'react';
import {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Stack,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

export type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };

export async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  const res = (await invoke(key, payload)) as Envelope<T>;
  if (!res || res.ok !== true) throw new Error(res && 'error' in res ? res.error : 'Something went wrong.');
  return res.data;
}

export const pct = (n: number): string => `${Math.round(n * 100)}%`;

export interface DecisionView {
  id: string;
  ref: string | null;
  text: string;
  status: string;
  pageTitle: string;
  pageUrl: string | null;
  accessible: boolean;
}

export interface FindingView {
  id: string;
  type: 'DRIFT' | 'ORPHAN';
  issueKey: string | null;
  issueUrl: string | null;
  decisionQuote: string | null;
  issueQuote: string | null;
  confidence: number;
  rationale: string;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  suggestedActions: string[];
  decision: DecisionView | null;
  commitment: {
    id: string;
    text: string;
    dueDate: string | null;
    assigneeAccountId: string | null;
    pageTitle: string;
    pageUrl: string | null;
    accessible: boolean;
  } | null;
}

const quoteBox = xcss({
  backgroundColor: 'color.background.neutral',
  borderLeftWidth: 'border.width.selected',
  borderLeftStyle: 'solid',
  borderLeftColor: 'color.border.bold',
  padding: 'space.100',
  borderRadius: 'radius.medium',
});

const card = xcss({
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  padding: 'space.200',
});

export const Quote = ({ label, text }: { label: string; text: string | null }) => (
  <Stack space="space.050">
    <Text size="small" weight="medium">
      {label}
    </Text>
    <Box xcss={quoteBox}>
      <Text>“{text ?? ''}”</Text>
    </Box>
  </Stack>
);

export const Card = ({ children }: { children: React.ReactNode }) => <Box xcss={card}>{children}</Box>;

export const statusLozenge = (s: string) =>
  s === 'OPEN' ? <Lozenge appearance="removed">Open</Lozenge> : s === 'DISMISSED' ? <Lozenge>Dismissed</Lozenge> : <Lozenge appearance="success">Resolved</Lozenge>;

export const ACTION_COPY: Record<string, { label: string; title: string; body: string; button: string }> = {
  COMMENT: {
    label: 'Add comment',
    title: 'Post the evidence as a comment?',
    body: 'DriftGuard will add a comment to this work item quoting the decision and the conflicting text, as you. The finding is then marked resolved.',
    button: 'Post comment',
  },
  LINK: {
    label: 'Link to decision',
    title: 'Link this work item to the decision page?',
    body: 'DriftGuard will add a web link from the work item to the Confluence decision page, as you.',
    button: 'Add link',
  },
  MARK_SUPERSEDED: {
    label: 'Mark decision superseded',
    title: 'Mark the decision as superseded?',
    body: 'DriftGuard will stop enforcing this decision everywhere and resolve its open findings. Update the Confluence page too so people know.',
    button: 'Mark superseded',
  },
  DISMISS: {
    label: 'Dismiss (not a conflict)',
    title: 'Dismiss this finding?',
    body: 'DriftGuard will remember that this work item does not conflict with this decision and will not flag the pair again.',
    button: 'Dismiss',
  },
  CREATE_TICKET: {
    label: 'Create ticket',
    title: 'Create a work item for this commitment?',
    body: 'DriftGuard will create a work item in this project, as you, assigned to the commitment owner with its due date, and link it back.',
    button: 'Create work item',
  },
};

/** Every write goes through this confirm step (CLAUDE.md rule 4). */
export function ConfirmModal(props: {
  action: string | null;
  context?: string;
  withNote?: boolean;
  onCancel: () => void;
  onConfirm: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const copy = props.action ? ACTION_COPY[props.action] : undefined;

  return (
    <ModalTransition>
      {copy ? (
        <Modal onClose={props.onCancel}>
          <ModalHeader>
            <ModalTitle>{copy.title}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Stack space="space.150">
              <Text>{copy.body}</Text>
              {props.context ? <Text weight="medium">{props.context}</Text> : null}
              {props.withNote ? (
                <TextArea name="note" placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
              ) : null}
              <Text size="small" color="color.text.subtlest">
                This action is recorded in the DriftGuard audit log.
              </Text>
              {error ? (
                <SectionMessage appearance="error">
                  <Text>{error}</Text>
                </SectionMessage>
              ) : null}
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button appearance="subtle" onClick={props.onCancel} isDisabled={busy}>
              Cancel
            </Button>
            <Button
              appearance="primary"
              isDisabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await props.onConfirm(note);
                  setNote('');
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Working…' : copy.button}
            </Button>
          </ModalFooter>
        </Modal>
      ) : null}
    </ModalTransition>
  );
}

export const DecisionLink = ({ d }: { d: DecisionView | null }) =>
  d ? (
    <Text>
      {d.ref ? <Text weight="bold">{d.ref} · </Text> : null}
      {d.pageUrl ? (
        <Link href={d.pageUrl} openNewTab>
          {d.pageTitle}
        </Link>
      ) : (
        d.pageTitle
      )}
    </Text>
  ) : null;

/** One drift finding with both quotes, confidence, rationale and the approved actions. */
export function DriftCard(props: { f: FindingView; onAction?: (f: FindingView, action: string) => void; showIssue?: boolean }) {
  const { f } = props;
  return (
    <Card>
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            {props.showIssue && f.issueKey ? (
              <Text weight="bold">
                {f.issueUrl ? (
                  <Link href={f.issueUrl} openNewTab>
                    {f.issueKey}
                  </Link>
                ) : (
                  f.issueKey
                )}
              </Text>
            ) : null}
            <DecisionLink d={f.decision} />
          </Inline>
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={f.confidence >= 0.85 ? 'removed' : 'moved'}>{pct(f.confidence)} confidence</Lozenge>
            {statusLozenge(f.status)}
          </Inline>
        </Inline>
        <Quote label="Decision says" text={f.decisionQuote} />
        <Quote label="This work item says" text={f.issueQuote} />
        <Text size="small">{f.rationale}</Text>
        {f.status === 'OPEN' && props.onAction ? (
          <Inline space="space.100" shouldWrap>
            {(['COMMENT', 'LINK', 'MARK_SUPERSEDED', 'DISMISS'] as const)
              .filter((a) => f.suggestedActions.includes(a))
              .filter((a) => a !== 'LINK' || !!f.decision?.pageUrl)
              .map((a) => (
                <Button key={a} appearance={a === 'COMMENT' ? 'primary' : a === 'DISMISS' ? 'subtle' : 'default'} onClick={() => props.onAction?.(f, a)}>
                  {ACTION_COPY[a]?.label ?? a}
                </Button>
              ))}
          </Inline>
        ) : null}
      </Stack>
    </Card>
  );
}

export const ErrorMessage = ({ error }: { error: string }) =>
  error ? (
    <SectionMessage appearance="error" title="DriftGuard">
      <Text>{error}</Text>
    </SectionMessage>
  ) : null;

export const SuccessMessage = ({ text }: { text: string }) =>
  text ? (
    <SectionMessage appearance="success">
      <Text>{text}</Text>
    </SectionMessage>
  ) : null;

export const H = Heading;
