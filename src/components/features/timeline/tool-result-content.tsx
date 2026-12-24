import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getToolResultPresentation } from '@/lib/tool-result-presentation';
import {
  getMessageRenderer,
  getToolResultRendererKinds,
  registerOfficialMessageRenderer,
  type IMessageRendererContext,
  type TMessageRendererOutput,
} from '@/lib/message-renderers';
import type { ITimelineToolResult } from '@/types/timeline';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import { platform, useExtensions } from '@/hooks/use-extensions';
import useIsMobile from '@/hooks/use-is-mobile';
import { useWorkbench } from '@/hooks/use-workbench';
import { messageRendererCandidates, type IMessageRendererCandidate } from '@/lib/plugins/contributions';
import { connectMessageRenderer } from '@/components/plugins/message-renderer-bridge';
import { withBase } from '@/lib/base-path';

const REMARK_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  img: ({ alt }) => <span>{alt}</span>,
};
const PRE_CLASS = 'whitespace-pre-wrap break-words font-mono text-xs [overflow-wrap:anywhere]';

const OfficialToolResultContent = ({
  result,
  output,
  presentation,
}: {
  result: ITimelineToolResult;
  output: string;
  presentation: ReturnType<typeof getToolResultPresentation>;
}) => {
  const t = useTranslations('timeline');
  const [rawOpen, setRawOpen] = useState(false);

  const isError = result.isError || presentation?.isError;
  const containerClass = cn(
    'mt-1 min-w-0 text-xs',
    isError ? 'text-negative' : 'text-muted-foreground',
  );

  if (!presentation) {
    return (
      <>
        {result.outputTruncated && <div className="mt-1 text-xs text-muted-foreground">{t('toolResultTruncated')}</div>}
        <pre className={cn(
          containerClass, PRE_CLASS,
          result.output && 'max-h-80 overflow-auto rounded border border-border/40 bg-muted/40 p-2',
        )}>{output}</pre>
      </>
    );
  }

  return (
    <div className={containerClass}>
      {result.outputTruncated && <div className="mb-1">{t('toolResultTruncated')}</div>}
      {isError && <div className="mb-1 font-medium">{t('toolResultError')}</div>}
      <div className="max-h-80 space-y-2 overflow-auto rounded border border-border/40 bg-muted/40 p-2">
        {presentation.blocks.map((block, index) => {
          if (block.kind === 'raw') return <pre key={index} className={PRE_CLASS}>{block.text}</pre>;
          if (block.kind === 'markdown') {
            return (
              <div key={index} className="prose prose-sm dark:prose-invert max-w-none text-xs text-inherit [overflow-wrap:anywhere] [&_h1]:text-base [&_h2]:text-sm [&_p]:whitespace-pre-wrap [&_pre]:overflow-auto [&_pre]:bg-muted [&_pre]:text-foreground [&_pre]:text-xs [&_code]:text-inherit [&_table]:block [&_table]:overflow-auto [&_a]:text-ui-blue">
                <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
                  {block.text}
                </ReactMarkdown>
              </div>
            );
          }
          return (
            <div key={index} className="space-y-1.5">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground [overflow-wrap:anywhere]">
                {block.exitCode !== undefined && (
                  <span className={cn(block.exitCode !== 0 && 'text-negative')}>
                    {t('toolResultExitCode', { code: block.exitCode })}
                  </span>
                )}
                {block.duration !== undefined && <span>{t('toolResultDuration', { seconds: block.duration })}</span>}
                {block.sessionId !== undefined && <span>{t('toolResultSession', { id: block.sessionId })}</span>}
              </div>
              {block.output && <pre className={PRE_CLASS}>{block.output}</pre>}
              {block.stderr && (
                <div className="text-negative">
                  <div className="mb-1 font-medium">stderr</div>
                  <pre className={PRE_CLASS}>{block.stderr}</pre>
                </div>
              )}
              {!block.output && !block.stderr && <span>{t('toolResultEmpty')}</span>}
            </div>
          );
        })}
      </div>
      <details className="group mt-1" open={rawOpen}>
        <summary onClick={(event) => { event.preventDefault(); setRawOpen(!rawOpen); }} className="flex min-h-11 w-fit cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2">
          <ChevronRight size={12} aria-hidden className="shrink-0 group-open:rotate-90" />
          {t('toolResultRaw')}
        </summary>
        {rawOpen && <pre className={cn(PRE_CLASS, 'max-h-80 overflow-auto rounded border border-border/40 bg-muted/40 p-2')}>{output}</pre>}
      </details>
    </div>
  );
};

const renderOfficialToolResult = ({ result, presentation }: IMessageRendererContext) => (
  <OfficialToolResultContent
    result={result}
    output={result.output || result.summary}
    presentation={presentation}
  />
);

registerOfficialMessageRenderer('tool-result', renderOfficialToolResult);
registerOfficialMessageRenderer('tool-result.command', renderOfficialToolResult);

const renderRendererPart = (part: { type: 'text' | 'markdown'; value: string }, key: string) => {
  if (part.type === 'text') return <pre key={key} className={PRE_CLASS}>{part.value}</pre>;
  return (
    <div key={key} className="prose prose-sm dark:prose-invert max-w-none text-xs text-inherit [overflow-wrap:anywhere] [&_h1]:text-base [&_h2]:text-sm [&_p]:whitespace-pre-wrap [&_pre]:overflow-auto [&_pre]:bg-muted [&_pre]:text-foreground [&_pre]:text-xs [&_code]:text-inherit [&_table]:block [&_table]:overflow-auto [&_a]:text-ui-blue">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>{part.value}</ReactMarkdown>
    </div>
  );
};

const MessageRendererOutput = ({ output }: { output: TMessageRendererOutput }) => (
  <div className="mt-1 min-w-0 space-y-2 text-xs text-muted-foreground">
    {output.type === 'blocks'
      ? output.blocks.map((part, index) => renderRendererPart(part, String(index)))
      : renderRendererPart(output, 'result')}
  </div>
);

const WebviewMessageRenderer = ({
  candidate,
  context,
  fallback,
}: {
  candidate: IMessageRendererCandidate;
  context: IMessageRendererContext;
  fallback: ReactNode;
}) => {
  const [output, setOutput] = useState<TMessageRendererOutput>();
  const [failed, setFailed] = useState(false);
  const frame = useRef<Window | null>(null);
  const bridge = useRef<ReturnType<typeof connectMessageRenderer> | null>(null);
  const workspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  const node = useActiveNodeIdStable();
  const extensions = useExtensions((state) => state.snapshot);
  const revision = extensions?.revision ?? 0;

  useEffect(() => {
    return () => {
      bridge.current?.dispose();
      bridge.current = null;
      frame.current = null;
    };
  }, [candidate.key, candidate.hash, context.kind, context.result.id]);

  if (failed || output) return output ? <MessageRendererOutput output={output} /> : <>{fallback}</>;
  if (!extensions || !workspaceId) return <>{fallback}</>;
  return (
    <div className="relative mt-1 min-h-8 min-w-0">
      {fallback}
      <iframe
        key={`${candidate.key}/${candidate.hash}/${context.result.id}`}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts"
        title={candidate.title}
        className="pointer-events-none absolute h-0 w-0 opacity-0"
        src={withBase('/api/plugin-frame')}
        onLoad={(event) => {
          const target = event.currentTarget.contentWindow;
          if (!target) return;
          if (frame.current === target) {
            bridge.current?.dispose();
            bridge.current = null;
            frame.current = null;
            setFailed(true);
            return;
          }
          bridge.current?.dispose();
          bridge.current = null;
          frame.current = target;
          bridge.current = connectMessageRenderer(target, {
            id: candidate.pluginId,
            node,
            workspaceId,
            viewId: candidate.viewId,
            declaration: candidate.declaration,
            context,
            hash: candidate.hash,
            expectedRevision: revision,
            result: setOutput,
            failed: () => setFailed(true),
          });
        }}
      />
    </div>
  );
};

const ToolResultContent = ({ result }: { result: ITimelineToolResult }) => {
  const output = result.output || result.summary;
  const presentation = useMemo(() => result.outputFormat === 'text' ? null : getToolResultPresentation(output), [output, result.outputFormat]);
  const mobile = useIsMobile();
  const workspaceId = useWorkspaceStore((state) => state.activeWorkspaceId);
  const extensions = useExtensions((state) => state.snapshot);
  const workbench = useWorkbench(mobile ? 'mobile' : 'desktop');
  const candidates = useMemo(
    () => extensions ? messageRendererCandidates(extensions, workspaceId, platform) : [],
    [extensions, workspaceId],
  );
  if (!output) return null;

  for (const kind of getToolResultRendererKinds(presentation)) {
    const context: IMessageRendererContext = { kind, result, presentation };
    const candidate = candidates.find((item) => item.key === workbench.rendererSelections[kind]);
    if (candidate) {
      return <WebviewMessageRenderer
        key={`${candidate.key}/${result.id}/${kind}`}
        candidate={candidate}
        context={context}
        fallback={<OfficialToolResultContent result={result} output={output} presentation={presentation} />}
      />;
    }
    const renderer = getMessageRenderer(kind, context);
    if (!renderer) continue;
    try {
      const rendered = renderer(context);
      if (rendered !== undefined) return rendered;
    } catch {
      // A custom renderer cannot make the official timeline unavailable.
    }
  }
  return <OfficialToolResultContent result={result} output={output} presentation={presentation} />;
};

export default memo(ToolResultContent);
