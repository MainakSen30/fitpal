CREATE TABLE "weekly_plan_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"routine_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_weekly_plan_days_weekday" CHECK ("weekly_plan_days"."weekday" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE TABLE "weekly_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weekly_plans_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "weekly_plan_days" ADD CONSTRAINT "weekly_plan_days_plan_id_weekly_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."weekly_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_plan_days" ADD CONSTRAINT "weekly_plan_days_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_plans" ADD CONSTRAINT "weekly_plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_plan_days_plan_weekday_unique" ON "weekly_plan_days" USING btree ("plan_id","weekday");--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_plan_days_plan_routine_unique" ON "weekly_plan_days" USING btree ("plan_id","routine_id");--> statement-breakpoint
CREATE INDEX "idx_weekly_plan_days_plan_id" ON "weekly_plan_days" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "idx_weekly_plan_days_routine_id" ON "weekly_plan_days" USING btree ("routine_id");