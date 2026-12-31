import { Fragment } from 'react';
import type { AccountInterest, InterestAmounts } from '../utils/interest';

type Props = {
  interest: AccountInterest[];
  accountNames: Map<number, string>;
};

/** What each savings account has paid, in total and per year. */
export function InterestSummary({ interest, accountNames }: Props) {
  const amounts = ({ gross, withholding, net }: InterestAmounts, currency: string) => [gross, withholding, net].map((value, index) => (
    <td key={index} className="iot-td iot-td--right">{value.toLocaleString('es-ES', { style: 'currency', currency })}</td>
  ));

  return (
    <section className="idb-card" aria-label="Intereses de cuentas remuneradas">
      <div className="sheet-header">
        <h3>Intereses de cuentas remuneradas</h3>
        <span>No cuentan como dividendos ni en la rentabilidad de la cartera</span>
      </div>
      {interest.length === 0 ? (
        <p className="idb-empty">Todavía no hay intereses. Marca con «Es un interés» los ingresos que lo sean.</p>
      ) : (
        <div className="iot-container">
          <table className="iot-table">
            <thead>
              <tr>
                <th className="iot-th">Cuenta</th>
                <th className="iot-th iot-th--right">Bruto</th>
                <th className="iot-th iot-th--right">Retención</th>
                <th className="iot-th iot-th--right">Neto</th>
              </tr>
            </thead>
            <tbody>
              {interest.map(account => (
                <Fragment key={account.accountId}>
                  <tr className="iot-row div-interest-total">
                    <td className="iot-td">{accountNames.get(account.accountId) ?? '—'}</td>
                    {amounts(account, account.currency)}
                  </tr>
                  {account.years.map(item => (
                    <tr key={item.year} className="iot-row div-interest-year">
                      <td className="iot-td">{item.year}</td>
                      {amounts(item, account.currency)}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
