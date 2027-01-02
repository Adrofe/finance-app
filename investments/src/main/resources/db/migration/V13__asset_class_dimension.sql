ALTER TABLE investments.investment_instrument_exposures
    ADD COLUMN IF NOT EXISTS asset_class VARCHAR(20);

ALTER TABLE investments.investment_instrument_exposures
    DROP CONSTRAINT IF EXISTS ck_instr_exposure_dimension;

ALTER TABLE investments.investment_instrument_exposures
    ADD CONSTRAINT ck_instr_exposure_dimension
    CHECK (dimension IN ('COUNTRY', 'REGION', 'SECTOR', 'INDUSTRY', 'MARKET_REGIME', 'ASSET_CLASS'));
