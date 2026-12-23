import { Card } from '@dulidan/design-system'
import { de as t, ERROR_CODES } from '../i18n/de'

/** Short help: how formulas work, the functions and the keys. */
export function HelpPage(): React.JSX.Element {
  return (
    <section aria-labelledby="help-title" className="grid-text-page">
      <h1 id="help-title">{t.help.title}</h1>
      <p>{t.help.intro}</p>
      <Card className="grid-card">
        <h2>{t.help.basics}</h2>
        <p>{t.help.basicsText}</p>
        <h2>{t.help.ranges}</h2>
        <p>{t.help.rangesText}</p>
      </Card>
      <Card className="grid-card">
        <h2>{t.help.functions}</h2>
        <dl className="grid-help-list">
          {t.help.list.map(([name, text]) => (
            <div key={name}>
              <dt>
                <code>={name}</code>
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card className="grid-card">
        <h2>{t.help.errors}</h2>
        <dl className="grid-help-list">
          {ERROR_CODES.map((code) => (
            <div key={code}>
              <dt>
                <code>{code}</code>
              </dt>
              <dd>{t.grid.error(code)}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card className="grid-card">
        <h2>{t.help.keys}</h2>
        <dl className="grid-help-list">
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
