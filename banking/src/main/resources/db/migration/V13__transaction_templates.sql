CREATE TABLE banking.transaction_templates (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(120) NOT NULL,
    mode VARCHAR(10) NOT NULL CHECK (mode IN ('EXPENSE', 'INCOME', 'TRANSFER')),
    amount NUMERIC(18,2),
    source_account_id BIGINT REFERENCES banking.accounts(id) ON DELETE SET NULL,
    destination_account_id BIGINT REFERENCES banking.accounts(id) ON DELETE SET NULL,
    category_id BIGINT REFERENCES banking.categories(id) ON DELETE SET NULL,
    merchant_id BIGINT REFERENCES banking.merchants(id) ON DELETE SET NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_transaction_templates_tenant ON banking.transaction_templates (tenant_id);
CREATE TABLE banking.transaction_template_tags (
    template_id BIGINT NOT NULL REFERENCES banking.transaction_templates(id) ON DELETE CASCADE,
    tag_id BIGINT NOT NULL REFERENCES banking.tags(id) ON DELETE CASCADE,
    PRIMARY KEY (template_id, tag_id)
);