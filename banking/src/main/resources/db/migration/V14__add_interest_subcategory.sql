-- Interest of savings accounts and deposits, taxed apart from dividends
INSERT INTO banking.categories (name, parent_id, code)
VALUES ('Interest', (SELECT id FROM banking.categories WHERE code = 'INC'), 'INC.INT')
ON CONFLICT (code) DO NOTHING;
