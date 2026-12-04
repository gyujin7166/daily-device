import { useId } from 'react';

import { useTranslations } from 'next-intl';

import type { ConditionSuggestions } from '../model/productAssistantResult';

type ConditionSuggestionListProps = ConditionSuggestions & {
  onSelect: (condition: string) => void;
};

export default function ConditionSuggestionList({
  categories,
  filters,
  onSelect,
}: ConditionSuggestionListProps) {
  const t = useTranslations('AiProductAssistant');
  const id = useId();
  const groups = [
    ...(categories.length > 0
      ? [{ name: t('suggestedProductTypes'), options: categories }]
      : []),
    ...filters,
  ];

  if (groups.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="mt-4 rounded-xl border border-line p-4 dark:border-dark-border"
    >
      <h3
        id={`${id}-title`}
        className="text-sm font-semibold text-ink dark:text-surface"
      >
        {t('conditionSuggestionsTitle')}
      </h3>
      <p className="mt-1 text-xs leading-5 text-muted dark:text-dark-muted">
        {t('conditionSuggestionsDescription')}
      </p>
      <div className="mt-3 space-y-3">
        {groups.map(({ name, options }, index) => (
          <div
            key={name}
            role="group"
            aria-labelledby={`${id}-group-${index}`}
            className="flex flex-wrap items-center gap-2"
          >
            <span
              id={`${id}-group-${index}`}
              className="w-full text-xs font-semibold text-muted sm:w-24 dark:text-dark-muted"
            >
              {name}
            </span>
            {options.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => onSelect(option)}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm text-ink transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:border-dark-border dark:bg-dark-panel dark:text-surface dark:hover:bg-dark-panel-hover"
              >
                {option}
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
