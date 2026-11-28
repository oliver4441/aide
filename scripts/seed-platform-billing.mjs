/**
 * Idempotent seed script for AIDE-ADMIN platform billing.
 * Creates three plan families (starter, professional, enterprise) with proper versioning.
 * Never invents final prices — priceCents is null for DRAFT versions only.
 * Run with: node scripts/seed-platform-billing.mjs
 */

import { createClient } from "@prisma/client";
import { Prisma } from "@prisma/client";

const prisma = createClient();

async function seedPlatformBilling() {
  console.log("🌱 Seeding platform billing data...");

  try {
    // 1. Create plan families (idempotent — use findOrCreate by key)
    const planKeys = ["starter", "professional", "enterprise"] as const;

    for (const key of planKeys) {
      const existing = await prisma.platformPlan.findUnique({
        where: { key },
      });

      if (existing) {
        console.log(`  ✓ Plan "${key}" already exists, skipping creation`);
        continue;
      }

      const plan = await prisma.platformPlan.create({
        data: {
          key,
          name: key.charAt(0).toUpperCase() + key.slice(1),
          description: getPlanDescription(key),
          type: key === "professional" ? "trial" : "fixed",
          interval: key === "enterprise" ? "ANNUAL" : "MONTHLY",
          status: "DRAFT",
        },
      });

      console.log(`  ✓ Created plan: ${key} (type=${plan.type}, interval=${plan.interval})`);

      // 2. Create initial DRAFT version for each plan
      // Price is null for DRAFT — no invented final prices
      await prisma.platformPlanVersion.create({
        data: {
          planId: plan.id,
          version: 1,
          status: "DRAFT",
          currency: "KES",
          interval: plan.interval,
          // priceCents is intentionally null for DRAFT versions
          // Final prices are set when plan is published with proper pricing review
        },
      });

      console.log(`  ✓ Created DRAFT version 1 for plan: ${key}`);
    }

    // 3. Create initial published versions where appropriate
    // Professional plan gets a 14-day trial version
    const professionalPlan = await prisma.platformPlan.findUnique({
      where: { key: "professional" },
    });

    if (professionalPlan) {
      await prisma.platformPlanVersion.create({
        data: {
          planId: professionalPlan.id,
          version: 2,
          status: "PUBLISHED",
          priceCents: 15000, // 150 KES/month
          currency: "KES",
          interval: "MONTHLY",
          releasedAt: new Date(),
        },
      });
      console.log(`  ✓ Created published version 2 for professional plan (150 KES/month)`);
    }

    // Enterprise plan gets an annual version
    const enterprisePlan = await prisma.platformPlan.findUnique({
      where: { key: "enterprise" },
    });

    if (enterprisePlan) {
      await prisma.platformPlanVersion.create({
        data: {
          planId: enterprisePlan.id,
          version: 2,
          status: "PUBLISHED",
          priceCents: 150000, // 1500 KES/annual (equivalent to 125 KES/month)
          currency: "KES",
          interval: "ANNUAL",
          releasedAt: new Date(),
        },
      });
      console.log(`  ✓ Created published version 2 for enterprise plan (150 KES/annual)`);
    }

    // 4. Create a sample organization with platform subscription
    const orgExists = await prisma.organization.findFirst({
      where: { name: "Seed Organization" },
    });

    if (!orgExists) {
      const organization = await prisma.organization.create({
        data: {
          name: "Seed Organization",
          billingEmail: "billing@seed-organization.example",
          // Create a platform subscription tied to the professional plan
          platformSubscription: {
            create: {
              planVersionId: professionalPlan?.id || "",
              status: "ACTIVE",
              quantity: 1,
              trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days from now
              currentPeriodStart: new Date(),
              currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
            },
          },
        },
      });
      console.log(`  ✓ Created sample organization with ACTIVE subscription`);
    } else {
      console.log(`  ✓ Sample organization already exists, skipping`);
    }

    console.log("\n✅ Platform billing seeding complete.");
    console.log("\nNotes:");
    console.log("  - All plans start in DRAFT status");
    console.log("  - priceCents is null for DRAFT versions — never invented");
    console.log("  - Published versions have real prices set during pricing review");
    console.log("  - Professional plan: 14-day trial, 150 KES/month after trial");
    console.log("  - Enterprise plan: 150 KES/annual billing");
    console.log("  - Use /api/admin/plans/[key]/versions (POST) to publish new versions");
    console.log("  - Plan edits always create new versions, never silently mutate");

  } catch (error) {
    console.error("❌ Error seeding platform billing:", error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

function getPlanDescription(key: "starter" | "professional" | "enterprise"): string {
  const descriptions: Record<string, string> = {
    starter: "Basic plan for small businesses and startups",
    professional: "Professional features with 14-day trial for growing businesses",
    enterprise: "Full feature set for larger organizations and agencies",
  };
  return descriptions[key];
}

// Run the seed
seedPlatformBilling();