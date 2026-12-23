import { Card } from '@dulidan/design-system'
import { de as t } from '../i18n/de'

/** Short help: first steps and keys. */
export function HelpPage(): React.JSX.Element {
  return (
    <section aria-labelledby="help-title" className="vertex-text-page">
      <h1 id="help-title">{t.help.title}</h1>
      <p>{t.help.intro}</p>
      <Card className="vertex-card">
        <ol className="vx-steps">
          {t.help.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </Card>
      <Card className="vertex-card">
        <h2>{t.help.keys}</h2>
        <dl className="vx-help-list">
          {t.help.keyList.map(([key, text]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </section>
  )
}
