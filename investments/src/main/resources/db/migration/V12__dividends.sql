-- Dividends received, each one tied to its income transaction in the banking service.
-- account_id and transaction_id point to banking tables, so they have no foreign key here.
create table if not exists investments.dividends (
    id                  bigserial primary key,
    tenant_id           bigint not null,
    instrument_id       bigint not null,
    account_id          bigint not null,
    transaction_id      bigint not null,
    payment_date        date not null,
    -- All amounts are in the currency of the account; gross = net + withholding
    gross_amount        numeric(18,2) not null,
    withholding_amount  numeric(18,2) not null default 0,
    net_amount          numeric(18,2) not null,
    currency            varchar(3) not null,
    -- net_amount at the exchange rate of payment_date
    net_amount_eur      numeric(18,2) not null,
    -- True when the amount was entered with the tax already taken off
    tax_paid            boolean not null,
    notes               varchar(500),
    created_at          timestamp not null,
    updated_at          timestamp not null,
    constraint fk_dividends_instrument foreign key (instrument_id)
        references investments.investment_instruments(id),
    constraint uq_dividends_tenant_transaction unique (tenant_id, transaction_id),
    constraint chk_dividends_net check (net_amount > 0),
    constraint chk_dividends_withholding check (withholding_amount >= 0)
);

create index if not exists idx_dividends_tenant_date on investments.dividends(tenant_id, payment_date);
create index if not exists idx_dividends_instrument on investments.dividends(instrument_id);
