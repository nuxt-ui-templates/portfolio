ALTER TABLE "market_products" ADD COLUMN "quantity" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "market_orders_one_active_per_user_product_idx" ON "market_orders" USING btree ("user_id","product_id") WHERE status <> 'cancelled';--> statement-breakpoint
CREATE INDEX "market_orders_product_id_idx" ON "market_orders" USING btree ("product_id");--> statement-breakpoint
DROP INDEX "market_orders_one_active_per_product_idx";