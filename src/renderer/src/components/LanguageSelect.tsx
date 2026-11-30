import { useTranslation } from 'react-i18next'
import { LANGUAGE_NAMES, LANGUAGES, matchLanguage, type Language } from '@shared/i18n'
import { Select } from '@/components/ui/Select'
import { useSettings } from '@/stores/settings'

/**
 * One dropdown for the app language. "System" is the first option rather than a separate switch,
 * so the list is never disabled and picking a language always works.
 */
export function LanguageSelect({ id }: { id?: string }): React.JSX.Element | null {
  const { t } = useTranslation()
  const settings = useSettings((state) => state.settings)
  const update = useSettings((state) => state.update)
  if (!settings) return null
  const system = matchLanguage(navigator.language)
  return (
    <Select
      id={id}
      aria-label={t('language.label')}
      value={settings.followSystemLanguage ? 'system' : settings.language}
      options={[
        { value: 'system', label: t('language.system'), hint: LANGUAGE_NAMES[system] },
        ...LANGUAGES.map((language) => ({ value: language, label: LANGUAGE_NAMES[language] }))
      ]}
      onChange={(value) =>
        void update(
          value === 'system'
            ? { followSystemLanguage: true, language: system }
            : { followSystemLanguage: false, language: value as Language }
        )
      }
    />
  )
}
