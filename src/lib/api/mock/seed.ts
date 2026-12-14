import type {
  Business, CatalogueTemplate, ProductWithUnits, PurchaseOrder, StockEvent, Supplier, Unit, User,
} from '../contract';
import { addDays, localDate } from '../../domain/dates';
import { applyEvent, emptyState, onHand } from '../../domain/projection';
import { round4 } from '../../domain/units';
import { CATALOGUE_TEMPLATES } from './catalogue.generated';

/**
 * Demo shop for the mock backend: "Mama Ngozi Foods", NGN, 18 products, 4 weeks of history.
 * Deterministic (seeded PRNG) so screenshots and tests are repeatable.
 */

type U = [name: string, factor: number, priceNaira: number | null, isDefault?: boolean, allowFraction?: boolean];
interface Spec {
  key: string; name: string; category: string; base: string; units: U[]; costPerBase: number; reorder: number;
  shelfLifeDays?: number; dailyDemandBase: number; restockBase: number; restockUnit: string; supplier: number;
  favourite?: boolean; runLow?: boolean;
}

const SPECS: Spec[] = [
  { key: 'garri-white', name: 'Garri (white)', category: 'Grains & flour', base: 'kg', units: [['kg', 1, 1200, false, true], ['cup', 0.25, 350, true], ['paint bucket', 4, 4600], ['50 kg bag', 50, 52000, false, true]], costPerBase: 950, reorder: 20, dailyDemandBase: 9, restockBase: 100, restockUnit: '50 kg bag', supplier: 0, favourite: true },
  { key: 'rice-local', name: 'Rice (local)', category: 'Grains & flour', base: 'kg', units: [['kg', 1, 1700, false, true], ['derica', 0.5, 900, true], ['50 kg bag', 50, 78000]], costPerBase: 1450, reorder: 25, dailyDemandBase: 11, restockBase: 100, restockUnit: '50 kg bag', supplier: 0, favourite: true },
  { key: 'beans-honey', name: 'Honey beans (oloyin)', category: 'Grains & flour', base: 'kg', units: [['kg', 1, 2100, false, true], ['derica', 0.5, 1100, true], ['50 kg bag', 50, 98000]], costPerBase: 1750, reorder: 15, dailyDemandBase: 6, restockBase: 50, restockUnit: '50 kg bag', supplier: 0, favourite: true },
  { key: 'egusi', name: 'Egusi (ground)', category: 'Soup ingredients', base: 'kg', units: [['kg', 1, 4200, false, true], ['cup', 0.2, 900, true]], costPerBase: 3300, reorder: 3, shelfLifeDays: 60, dailyDemandBase: 1.2, restockBase: 10, restockUnit: 'kg', supplier: 1, favourite: true },
  { key: 'ogbono', name: 'Ogbono (ground)', category: 'Soup ingredients', base: 'kg', units: [['kg', 1, 6000, false, true], ['cup', 0.2, 1300, true]], costPerBase: 4800, reorder: 2, shelfLifeDays: 60, dailyDemandBase: 0.35, restockBase: 5, restockUnit: 'kg', supplier: 1 },
  { key: 'crayfish', name: 'Crayfish (ground)', category: 'Soup ingredients', base: 'kg', units: [['kg', 1, 7000, false, true], ['cup', 0.15, 1100, true]], costPerBase: 5500, reorder: 2, shelfLifeDays: 45, dailyDemandBase: 0.6, restockBase: 6, restockUnit: 'kg', supplier: 1, favourite: true, runLow: true },
  { key: 'stockfish', name: 'Stockfish (medium)', category: 'Fish & meat', base: 'piece', units: [['piece', 1, 6500, true]], costPerBase: 5000, reorder: 5, dailyDemandBase: 0.9, restockBase: 30, restockUnit: 'piece', supplier: 2 },
  { key: 'catfish-dried', name: 'Dried catfish', category: 'Fish & meat', base: 'piece', units: [['piece', 1, 2500, true]], costPerBase: 1800, reorder: 10, shelfLifeDays: 30, dailyDemandBase: 1.6, restockBase: 40, restockUnit: 'piece', supplier: 2 },
  { key: 'palm-oil', name: 'Palm oil', category: 'Oils', base: 'litre', units: [['litre', 1, 2800, false, true], ['75 cl bottle', 0.75, 2200, true], ['25 L keg', 25, 62000]], costPerBase: 2200, reorder: 10, shelfLifeDays: 180, dailyDemandBase: 4, restockBase: 50, restockUnit: '25 L keg', supplier: 0, favourite: true },
  { key: 'yam', name: 'Yam (tuber)', category: 'Fresh produce', base: 'tuber', units: [['tuber', 1, 4500, true]], costPerBase: 3400, reorder: 10, shelfLifeDays: 21, dailyDemandBase: 3, restockBase: 40, restockUnit: 'tuber', supplier: 0, favourite: true },
  { key: 'plantain', name: 'Plantain', category: 'Fresh produce', base: 'finger', units: [['finger', 1, 350, true], ['bunch', 20, 6000]], costPerBase: 220, reorder: 30, shelfLifeDays: 6, dailyDemandBase: 18, restockBase: 100, restockUnit: 'bunch', supplier: 0, favourite: true },
  { key: 'ugu', name: 'Ugu leaves', category: 'Fresh produce', base: 'bunch', units: [['bunch', 1, 500, true]], costPerBase: 300, reorder: 10, shelfLifeDays: 3, dailyDemandBase: 7, restockBase: 30, restockUnit: 'bunch', supplier: 0, favourite: true, runLow: true },
  { key: 'pepper-fresh', name: 'Fresh pepper (ata rodo)', category: 'Fresh produce', base: 'kg', units: [['kg', 1, 3500, false, true], ['cup', 0.1, 400, true]], costPerBase: 2400, reorder: 2, shelfLifeDays: 4, dailyDemandBase: 1.1, restockBase: 6, restockUnit: 'kg', supplier: 0, favourite: true },
  { key: 'iru', name: 'Locust beans (iru)', category: 'Soup ingredients', base: 'wrap', units: [['wrap', 1, 200, true]], costPerBase: 120, reorder: 20, shelfLifeDays: 10, dailyDemandBase: 6, restockBase: 60, restockUnit: 'wrap', supplier: 1 },
  { key: 'seasoning', name: 'Seasoning cubes', category: 'Packaged', base: 'cube', units: [['cube', 1, 25], ['pack (100)', 100, 1900, true], ['carton (24 packs)', 2400, 43000]], costPerBase: 16, reorder: 400, dailyDemandBase: 160, restockBase: 2400, restockUnit: 'carton (24 packs)', supplier: 1, favourite: true },
  { key: 'noodles', name: 'Instant noodles 70 g', category: 'Packaged', base: 'pack', units: [['pack', 1, 300, true], ['carton (40)', 40, 11000]], costPerBase: 250, reorder: 40, shelfLifeDays: 240, dailyDemandBase: 22, restockBase: 160, restockUnit: 'carton (40)', supplier: 1, favourite: true },
  { key: 'semolina', name: 'Semolina 1 kg', category: 'Packaged', base: 'pack', units: [['pack', 1, 1800, true]], costPerBase: 1450, reorder: 10, shelfLifeDays: 200, dailyDemandBase: 0.4, restockBase: 20, restockUnit: 'pack', supplier: 1 },
  { key: 'tomato-paste', name: 'Tomato paste 210 g', category: 'Packaged', base: 'tin', units: [['tin', 1, 650, true], ['carton (50)', 50, 30000]], costPerBase: 520, reorder: 24, shelfLifeDays: 300, dailyDemandBase: 5, restockBase: 50, restockUnit: 'carton (50)', supplier: 1 },
];

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable fake UUIDs so the seed is deterministic. */
function sid(prefix: string, n: number): string {
  const h = (prefix + n).split('').reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(8, '0');
  const tail = n.toString(16).padStart(12, '0');
  return `${h}-0000-4000-8000-${tail}`;
}

export const DEMO_BUSINESS: Business = { id: sid('biz', 1), name: 'Mama Ngozi Foods', currency: 'NGN', createdAt: '2026-11-01T08:00:00.000Z' };
export const DEMO_USERS: User[] = [
  { id: sid('usr', 1), name: 'Ngozi', role: 'owner', phone: '+2348000000001' },
  { id: sid('usr', 2), name: 'Tunde', role: 'manager', phone: '+2348000000002' },
  { id: sid('usr', 3), name: 'Amaka', role: 'attendant', phone: '+2348000000003' },
];

/**
 * FE-07.1 (DEF-011): the catalogue the demo backend serves, generated from docs/PROPOSED_CATALOGUE.md
 * (34 items, pending product-owner approval). The demo shop's own products (SPECS) are 18 of them.
 */
export function catalogueTemplates(): CatalogueTemplate[] {
  return CATALOGUE_TEMPLATES.map((t) => ({ ...t, units: t.units.map((u) => ({ ...u })) }));
}

/** The demo shop's 18 products as templates; tests check they match the catalogue exactly. */
export function seedTemplates(): CatalogueTemplate[] {
  return SPECS.map((s) => ({
    key: s.key, name: s.name, category: s.category,
    units: s.units.map(([name, factor, , isDefault, allowFraction]) => ({ name, factor, isBase: name === s.base, isDefaultSale: !!isDefault, allowFraction: !!allowFraction })),
  }));
}

export interface SeedData {
  products: ProductWithUnits[];
  events: StockEvent[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
}

export function buildSeed(today: string = localDate()): SeedData {
  const rnd = mulberry32(20261206);
  const createdAt = new Date(`${addDays(today, -29)}T08:00:00`).toISOString();

  const suppliers: Supplier[] = [
    { id: sid('sup', 1), name: 'Mile 12 Market — Alhaji Musa', phone: '+2348000000101', leadTimeDays: 1, updatedAt: createdAt },
    { id: sid('sup', 2), name: 'Oyingbo Wholesale Ltd', phone: '+2348000000102', leadTimeDays: 2, updatedAt: createdAt },
    { id: sid('sup', 3), name: 'Aba Stockfish Imports', phone: '+2348000000103', leadTimeDays: 14, note: 'Imported — order 2 weeks ahead', updatedAt: createdAt },
  ];

  const products: ProductWithUnits[] = SPECS.map((s, i) => {
    const id = sid('prd', i + 1);
    const units: Unit[] = s.units.map(([name, factor, price, isDefault, allowFraction], j) => ({
      id: sid(`unt${i}`, j + 1), productId: id, name, factor, isBase: name === s.base,
      sellPriceMinor: price == null ? undefined : price * 100, isDefaultSale: !!isDefault, allowFraction: !!allowFraction,
    }));
    return { id, name: s.name, category: s.category, reorderLevelBase: s.reorder, isFavourite: !!s.favourite, updatedAt: createdAt, units };
  });

  const events: StockEvent[] = [];
  const state = emptyState();
  let n = 0;
  const staff = [DEMO_USERS[0], DEMO_USERS[2], DEMO_USERS[2], DEMO_USERS[1]];
  // DEF-016: never date demo events in the future. Today's early-morning deliveries (07:00–08:00) used
  // to be "in the future" when the app was opened before 8 am, which then overrode stock counts.
  const latest = Date.now() - 60_000;
  const at = (day: string, hour: number) => {
    const h = Math.floor(hour);
    const m = Math.floor((hour - h) * 60);
    const t = new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`).getTime();
    return new Date(Math.min(t, latest)).toISOString();
  };
  const push = (e: StockEvent) => { events.push(e); applyEvent(state, e); };

  const stockIn = (pi: number, day: string, hour: number, qtyBase: number, expiryOffset?: number) => {
    const s = SPECS[pi];
    const p = products[pi];
    const unit = p.units.find((u) => u.name === s.restockUnit)!;
    const qty = round4(qtyBase / unit.factor);
    const costVar = 1 + (rnd() - 0.4) * 0.08;
    const costPerUnit = Math.round(s.costPerBase * unit.factor * costVar) * 100;
    push({
      id: sid('evt', ++n), type: 'stock_in', businessId: DEMO_BUSINESS.id, productId: p.id, deviceId: 'seed', userId: DEMO_USERS[0].id,
      occurredAt: at(day, hour),
      payload: { batchId: sid('bat', n), unitId: unit.id, qty, qtyBase, costPerUnitMinor: costPerUnit, totalCostMinor: Math.round(costPerUnit * qty), expiryDate: s.shelfLifeDays ? addDays(day, expiryOffset ?? s.shelfLifeDays) : undefined, supplierId: suppliers[s.supplier].id },
    });
  };

  const start = addDays(today, -28);
  SPECS.forEach((s, i) => stockIn(i, start, 7.5, s.restockBase * 1.2));

  for (let d = 0; d <= 28; d++) {
    const day = addDays(start, d);
    const isToday = day === today;
    const weekendBoost = [0, 6].includes(new Date(`${day}T12:00:00`).getDay()) ? 1.3 : 1;
    SPECS.forEach((s, i) => {
      const p = products[i];
      const level = onHand(state.products.get(p.id));
      const lateDays = d >= 24;
      if (d > 0 && level <= s.reorder * 1.3 && !(s.runLow && lateDays) && rnd() < 0.75) {
        // perishables bought fresh; make some batches land close to expiry for the alerts demo
        const expiryOffset = s.shelfLifeDays && s.shelfLifeDays <= 6 && d >= 25 ? Math.max(1, s.shelfLifeDays - 2) : undefined;
        stockIn(i, day, 7 + rnd(), s.restockBase, expiryOffset);
      }
      // spoilage of fresh produce
      if (s.shelfLifeDays && s.shelfLifeDays <= 6 && rnd() < 0.22 && !isToday) {
        const sale = p.units.find((u) => u.isDefaultSale)!;
        const qty = Math.max(1, Math.round(rnd() * 3));
        push({ id: sid('evt', ++n), type: 'spoilage', businessId: DEMO_BUSINESS.id, productId: p.id, deviceId: 'seed', userId: DEMO_USERS[0].id, occurredAt: at(day, 18.5), payload: { unitId: sale.id, qty, qtyBase: round4(qty * sale.factor), reason: rnd() < 0.6 ? 'spoiled' : 'expired' } });
      }
      if (!s.shelfLifeDays && rnd() < 0.03) {
        const sale = p.units.find((u) => u.isDefaultSale)!;
        push({ id: sid('evt', ++n), type: 'spoilage', businessId: DEMO_BUSINESS.id, productId: p.id, deviceId: 'seed', userId: DEMO_USERS[1].id, occurredAt: at(day, 12), payload: { unitId: sale.id, qty: 1, qtyBase: sale.factor, reason: rnd() < 0.5 ? 'damaged' : 'pests' } });
      }
      // sales
      const hoursOpen = isToday ? Math.max(0, Math.min(new Date().getHours() + new Date().getMinutes() / 60, 19) - 8) / 11 : 1;
      let demand = s.dailyDemandBase * weekendBoost * (0.6 + rnd() * 0.8) * hoursOpen;
      const priced = p.units.filter((u) => u.sellPriceMinor != null);
      let guard = 0;
      while (demand > 0 && guard++ < 60) {
        const unit = rnd() < 0.7 ? priced.find((u) => u.isDefaultSale)! : priced[Math.floor(rnd() * priced.length)];
        if (unit.factor > s.dailyDemandBase * 2) continue; // nobody buys a whole bag every day
        const qty = unit.allowFraction && rnd() < 0.2 ? 0.5 : Math.max(1, Math.round(rnd() * 3));
        const qtyBase = round4(qty * unit.factor);
        if (qtyBase > onHand(state.products.get(p.id))) break;
        demand -= qtyBase;
        const hour = 8 + rnd() * (isToday ? Math.max(0.5, hoursOpen * 11) : 11);
        push({ id: sid('evt', ++n), type: 'sale', businessId: DEMO_BUSINESS.id, productId: p.id, deviceId: 'seed', userId: staff[Math.floor(rnd() * staff.length)].id, occurredAt: at(day, hour), payload: { unitId: unit.id, qty, qtyBase, unitPriceMinor: unit.sellPriceMinor!, totalMinor: Math.round(unit.sellPriceMinor! * qty) } });
      }
    });
  }

  const purchaseOrders: PurchaseOrder[] = [
    {
      id: sid('po', 1), supplierId: suppliers[2].id, status: 'sent', createdAt: new Date(`${addDays(today, -3)}T10:00:00`).toISOString(), expectedAt: addDays(today, 11), updatedAt: createdAt,
      lines: [{ productId: products[6].id, unitId: products[6].units[0].id, qty: 30, expectedCostPerUnitMinor: 510000 }, { productId: products[7].id, unitId: products[7].units[0].id, qty: 40, expectedCostPerUnitMinor: 185000 }],
    },
  ];

  return { products, events, suppliers, purchaseOrders };
}
