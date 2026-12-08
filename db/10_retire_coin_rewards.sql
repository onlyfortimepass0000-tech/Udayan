-- Udayan 10 — the coin-spend rewards (candle, fee discount, gift, Year-2 renewal) are retired; loyalty rewards replace them.
-- Rows are kept (past vouchers still refer to them), just switched off. Idempotent.
update udayan.rewards set active = false where active;
