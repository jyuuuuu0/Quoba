import { Fragment, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { type Inline, parseAnswer } from '@/lib/answer-markdown'
import { useEngine } from '@/stores/engine'
import { useSearch } from '@/stores/search'

/** A "[1]" marker in the answer, as a clickable mint citation number. */
function Cite({ number }: { number: number }): React.JSX.Element {
  const { t } = useTranslation()
  const citation = useSearch((state) => state.answer.citations.find((item) => item.number === number))
  const select = useSearch((state) => state.select)
  return (
    <button
      type="button"
      disabled={!citation}
      onClick={() => citation && select({ kind: 'citation', citation })}
      aria-label={t('search.openSource', { number })}
      className="mx-px align-super text-[10px] font-semibold text-mint hover:underline"
    >
      {number}
    </button>
  )
}

function Inlines({ parts }: { parts: Inline[] }): React.JSX.Element {
  return (
    <>
      {parts.map((part, index) => {
        switch (part.kind) {
          case 'text':
            return <Fragment key={index}>{part.text}</Fragment>
          case 'strong':
            return (
              <strong key={index} className="font-semibold text-fg">
                <Inlines parts={part.children} />
              </strong>
            )
          case 'em':
            return (
              <em key={index}>
                <Inlines parts={part.children} />
              </em>
            )
          case 'code':
            return (
              <code key={index} className="rounded bg-white/5 px-1 py-px font-mono text-[0.9em]">
                {part.text}
              </code>
            )
          case 'cite':
            return <Cite key={index} number={part.number} />
        }
      })}
    </>
  )
}

/** Lines of one block, kept on their own lines as the answer wrote them. */
function Lines({ lines }: { lines: Inline[][] }): React.JSX.Element {
  return (
    <>
      {lines.map((line, index) => (
        <Fragment key={index}>
          {index > 0 && <br />}
          <Inlines parts={line} />
        </Fragment>
      ))}
    </>
  )
}

/** The answer's Markdown (bold, lists, headings, code) rendered as elements, never as raw HTML. */
function AnswerText({ text }: { text: string }): React.JSX.Element {
  const blocks = useMemo(() => parseAnswer(text), [text])
  return (
    <div data-selectable className="flex flex-col gap-3 text-md leading-[1.7] text-[#e4e4e7]">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={index} className="m-0 font-semibold text-fg">
                <Inlines parts={block.content} />
              </p>
            )
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul'
            return (
              <List
                key={index}
                className={`m-0 flex flex-col gap-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inlines parts={item} />
                  </li>
                ))}
              </List>
            )
          }
          case 'quote':
            return (
              <blockquote key={index} className="m-0 border-l-2 border-line pl-3 text-fg-muted">
                <Lines lines={block.lines} />
              </blockquote>
            )
          case 'code':
            return (
              <pre key={index} className="m-0 overflow-x-auto rounded bg-white/5 p-3 font-mono text-sm">
                {block.text}
              </pre>
            )
          case 'paragraph':
            return (
              <p key={index} className="m-0">
                <Lines lines={block.lines} />
              </p>
            )
        }
      })}
    </div>
  )
}

export function AnswerSection(): React.JSX.Element | null {
  const { t } = useTranslation()
  const answer = useSearch((state) => state.answer)
  const query = useSearch((state) => state.query)
  const signedIn = useEngine((state) => state.auth.signedIn)
  const signingIn = useEngine((state) => state.signingIn)
  const signIn = useEngine((state) => state.signIn)
  const run = useSearch((state) => state.run)

  // A cancelled or failed sign-in just leaves the button as it was; only a success retries.
  const signInAndRetry = async (): Promise<void> => {
    try {
      await signIn()
    } catch {
      return
    }
    void run()
  }

  if (!signedIn) {
    if (!query) return null
    return (
      <section className="flex items-center gap-3 rounded-card border border-line px-4 py-3">
        <div className="flex flex-1 flex-col">
          <span>{t('answer.signInTitle')}</span>
          <span className="text-sm text-fg-subtle">{t('answer.signInBody')}</span>
        </div>
        <Button variant="primary" size="sm" disabled={signingIn} onClick={() => void signInAndRetry()}>
          {signingIn ? t('answer.waitingForBrowser') : t('answer.signIn')}
        </Button>
      </section>
    )
  }

  if (answer.phase === 'idle') return null

  return (
    <section aria-label={t('answer.label')} aria-live="polite" className="flex flex-col gap-1.5">
      <span className="flex items-center gap-2 text-xs font-medium text-fg-subtle">
        {t('answer.label')}
        {(answer.phase === 'thinking' || answer.phase === 'preliminary') && (
          <>
            <Spinner label={t('answer.thinking')} className="size-3" />
            <span className="font-normal">
              {answer.phase === 'preliminary'
                ? t('answer.verifying')
                : (answer.progress ?? t('answer.thinking'))}
            </span>
          </>
        )}
      </span>
      {answer.phase === 'error' ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3">
            <p className="m-0 flex-1 text-fg-muted">{t(`answer.errors.${answer.error ?? 'unknown'}`)}</p>
            {answer.error === 'sign-in-again' && (
              <Button size="sm" disabled={signingIn} onClick={() => void signInAndRetry()}>
                {signingIn ? t('answer.waitingForBrowser') : t('answer.signInAgain')}
              </Button>
            )}
          </div>
          {/* AutoRAG's own message helps troubleshooting but means nothing to most people. */}
          {answer.detail && (
            <details className="text-xs text-fg-faint">
              <summary className="cursor-default hover:text-fg-subtle">{t('search.skip.details')}</summary>
              <p data-selectable className="m-0 mt-1 break-words">
                {answer.detail}
              </p>
            </details>
          )}
        </div>
      ) : (
        answer.text && <AnswerText text={answer.text} />
      )}
    </section>
  )
}
