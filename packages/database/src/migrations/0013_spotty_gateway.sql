ALTER TABLE "users" ADD COLUMN "date_of_birth" date;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "biological_sex" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "height_cm" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "weight_kg" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "target_weight_kg" numeric(7, 2);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "injuries" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "illnesses" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "physical_limitations" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "additional_health_info" text;