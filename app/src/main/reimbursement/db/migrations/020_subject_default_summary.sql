UPDATE account_subject
SET default_summary = '支付' || TRIM(name)
WHERE name IS NOT NULL
  AND TRIM(name) <> '';
