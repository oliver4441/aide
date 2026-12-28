"use client";
import { useMemo } from "react";
import db, { SaleRecord } from "@/lib/db";
import { useLiveQuery } from "dexie-react-hooks";

export interface DashboardDay {
  key: string;
  label: string;
  dateLabel: string;
  revenue: number;
  sales: number;
}

interface DashboardData {
  todaySalesCount: number;
  todayRevenue: number;
  todayProfit: number;
  todayCost: number;
  lowStockProducts: number;
  totalProducts: number;
  recentSales: SaleRecord[];
  weekSeries: DashboardDay[];
  weekRevenue: number;
  weekProfit: number;
  weekSalesCount: number;
  loading: boolean;
}

function getStartOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getStartOfDayIso(date: Date = new Date()): string {
  return getStartOfDay(date).toISOString();
}

function getDaysAgoStart(days: number): Date {
  const d = getStartOfDay();
  d.setDate(d.getDate() - days);
  return d;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

export function useDashboard(businessId?: string): DashboardData {
  const today = getStartOfDayIso();
  const weekStartDate = getDaysAgoStart(6);
  const weekStart = weekStartDate.toISOString();

  const todaySales = useLiveQuery(
    () =>
      businessId
        ? db.sales
            .where("businessId")
            .equals(businessId)
            .and((s) => s.createdAt >= today)
            .toArray()
        : db.sales.where("createdAt").aboveOrEqual(today).toArray(),
    [businessId, today]
  );

  const weekSales = useLiveQuery(
    () =>
      businessId
        ? db.sales
            .where("businessId")
            .equals(businessId)
            .and((s) => s.createdAt >= weekStart)
            .toArray()
        : db.sales.where("createdAt").aboveOrEqual(weekStart).toArray(),
    [businessId, weekStart]
  );

  const recentSales = useLiveQuery(
    async () => {
      const rows = businessId
        ? await db.sales.where("businessId").equals(businessId).toArray()
        : await db.sales.toArray();
      return rows
        .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
        .slice(0, 6);
    },
    [businessId]
  );

  const products = useLiveQuery(
    () =>
      businessId
        ? db.products.where("businessId").equals(businessId).toArray()
        : db.products.toArray(),
    [businessId]
  );

  return useMemo(() => {
    const loading =
      todaySales === undefined ||
      weekSales === undefined ||
      recentSales === undefined ||
      products === undefined;

    let activeCount = 0;
    let lowStockCount = 0;
    if (products) {
      for (let i = 0; i < products.length; i++) {
        const p = products[i];
        if (!p.deletedAt) {
          activeCount++;
          if (!p.isService && p.quantity <= p.lowStock) {
            lowStockCount++;
          }
        }
      }
    }

    let todayRevenue = 0;
    let todayProfit = 0;
    let todayCost = 0;
    const todayList = todaySales ?? [];
    for (let i = 0; i < todayList.length; i++) {
      const s = todayList[i];
      todayRevenue += Number(s.total) || 0;
      todayProfit += Number(s.profit) || 0;
      todayCost += Number(s.cost) || 0;
    }

    let weekRevenue = 0;
    let weekProfit = 0;
    const weekList = weekSales ?? [];
    for (let i = 0; i < weekList.length; i++) {
      const s = weekList[i];
      weekRevenue += Number(s.total) || 0;
      weekProfit += Number(s.profit) || 0;
    }

    const days: DashboardDay[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = getDaysAgoStart(i);
      const key = localDateKey(d);
      days.push({
        key,
        label: d.toLocaleDateString("en-KE", { weekday: "short" }),
        dateLabel: d.toLocaleDateString("en-KE", { day: "numeric", month: "short" }),
        revenue: 0,
        sales: 0,
      });
    }

    const byKey = new Map(days.map((day) => [day.key, day]));
    for (let i = 0; i < weekList.length; i++) {
      const s = weekList[i];
      const d = new Date(s.createdAt);
      if (isNaN(d.getTime())) continue;
      const bucket = byKey.get(localDateKey(d));
      if (!bucket) continue;
      bucket.revenue += Number(s.total) || 0;
      bucket.sales += 1;
    }

    return {
      todaySalesCount: todayList.length,
      todayRevenue,
      todayProfit,
      todayCost,
      lowStockProducts: lowStockCount,
      totalProducts: activeCount,
      recentSales: recentSales ?? [],
      weekSeries: days,
      weekRevenue,
      weekProfit,
      weekSalesCount: weekList.length,
      loading,
    };
  }, [todaySales, weekSales, recentSales, products]);
}
