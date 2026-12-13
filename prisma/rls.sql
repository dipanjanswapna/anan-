-- Example RLS setup. Review before running in production.
-- Enable RLS on sensitive tables:
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PromoRedemption" ENABLE ROW LEVEL SECURITY;

-- Example policy: users can only see their own orders.
-- CREATE POLICY user_orders ON "Order" FOR SELECT USING ("userId" = current_setting('app.user_id', true));
-- Set app.user_id per request in the API transaction.