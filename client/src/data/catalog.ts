import type { CustomerCategory, ProductCategory, UnitOfMeasure } from "@/types/domain";

/** Fictional brands and suppliers. Any resemblance to real businesses is coincidental. */
export const SUPPLIERS = [
  "Gulf Agro Foods LLC",
  "Emirates Pantry Trading",
  "Al Waha Food Industries",
  "Coastal Dairy Co.",
  "Desert Spice Traders",
  "Arabian Grain Mills",
  "Polar Frozen Foods FZE",
  "Sunbelt Beverages LLC",
];

/** [name, unit, unitsPerCarton, purchase AED, retail AED, shelfLifeDays, weightKg] */
type Row = [string, UnitOfMeasure, number, number, number, number, number];

export const PRODUCT_ROWS: Record<ProductCategory, { supplier: number; rows: Row[] }> = {
  rice_grains: {
    supplier: 5,
    rows: [
      ["Golden Dune Basmati Rice 5kg", "bag", 4, 28.5, 39.75, 540, 5],
      ["Golden Dune Basmati Rice 10kg", "bag", 2, 54, 74.5, 540, 10],
      ["Falcon Fields Sella Rice 5kg", "bag", 4, 24, 33.5, 540, 5],
      ["Oasis Farms Calrose Rice 2kg", "bag", 10, 9.6, 14.25, 540, 2],
      ["Falcon Fields Red Lentils 1kg", "bag", 12, 5.2, 7.95, 365, 1],
      ["Oasis Farms Chickpeas 1kg", "bag", 12, 5.8, 8.75, 365, 1],
      ["Sahra Bulgur Wheat 1kg", "bag", 12, 4.4, 6.5, 365, 1],
      ["Golden Dune Quinoa 500g", "pack", 12, 9.1, 13.95, 365, 0.5],
    ],
  },
  cooking_oils: {
    supplier: 0,
    rows: [
      ["Pearl Coast Sunflower Oil 1.8L", "bottle", 6, 11.2, 15.95, 365, 1.7],
      ["Pearl Coast Sunflower Oil 3L", "bottle", 4, 17.8, 24.5, 365, 2.8],
      ["Al Waha Corn Oil 1.5L", "bottle", 6, 12.4, 17.25, 365, 1.4],
      ["Al Waha Extra Virgin Olive Oil 500ml", "bottle", 12, 16.5, 24.95, 540, 0.5],
      ["Noor Vegetable Ghee 1kg", "tin", 12, 14.2, 19.75, 365, 1],
      ["Pearl Coast Canola Oil 1.5L", "bottle", 6, 10.9, 15.5, 365, 1.4],
      ["Al Waha Pure Ghee 500g", "jar", 12, 21, 29.95, 365, 0.5],
      ["Noor Frying Oil 18L", "tin", 1, 92, 119, 365, 17],
    ],
  },
  beverages: {
    supplier: 7,
    rows: [
      ["Bay Fresh Mineral Water 500ml x12", "pack", 2, 4.2, 6.5, 365, 6],
      ["Bay Fresh Mineral Water 1.5L x6", "pack", 2, 5.1, 7.75, 365, 9],
      ["Oasis Farms Orange Juice 1L", "bottle", 12, 4.6, 6.95, 120, 1],
      ["Oasis Farms Mango Nectar 1L", "bottle", 12, 4.3, 6.5, 120, 1],
      ["Sahra Laban Up Soda 330ml x6", "pack", 4, 6.9, 9.95, 270, 2],
      ["Noor Black Tea 100 bags", "box", 24, 8.8, 12.75, 720, 0.2],
      ["Noor Arabic Coffee 250g", "pack", 24, 13.5, 19.5, 365, 0.25],
      ["Bay Fresh Energy Drink 250ml x4", "pack", 6, 9.4, 13.95, 365, 1],
    ],
  },
  dairy: {
    supplier: 3,
    rows: [
      ["Pearl Coast Fresh Milk 2L", "bottle", 6, 7.6, 10.5, 10, 2],
      ["Pearl Coast Laban 1L", "bottle", 12, 3.9, 5.5, 14, 1],
      ["Pearl Coast Greek Yoghurt 500g", "pack", 12, 6.2, 8.95, 21, 0.5],
      ["Oasis Farms Cheddar Slices 200g", "pack", 24, 7.1, 10.25, 90, 0.2],
      ["Oasis Farms Labneh 400g", "jar", 12, 8.3, 11.95, 45, 0.4],
      ["Pearl Coast Butter Unsalted 400g", "pack", 20, 13.9, 19.5, 180, 0.4],
      ["Sahra Feta Cheese 500g", "tin", 12, 10.5, 14.95, 180, 0.5],
      ["Pearl Coast Long Life Milk 1L x4", "pack", 3, 12.4, 17.5, 180, 4],
    ],
  },
  snacks: {
    supplier: 1,
    rows: [
      ["Crunchy Dunes Potato Chips Salted 150g", "pack", 24, 3.4, 5.25, 180, 0.15],
      ["Crunchy Dunes Chips Chilli 150g", "pack", 24, 3.4, 5.25, 180, 0.15],
      ["Falcon Fields Mixed Nuts 300g", "jar", 12, 15.8, 22.95, 270, 0.3],
      ["Sahra Roasted Peanuts 400g", "pack", 20, 6.1, 8.95, 270, 0.4],
      ["Crunchy Dunes Popcorn Butter 3-pack", "pack", 24, 4.5, 6.75, 270, 0.3],
      ["Noor Dates Khalas 1kg", "box", 10, 14.5, 21.5, 365, 1],
      ["Falcon Fields Trail Mix 250g", "pack", 20, 9.2, 13.5, 270, 0.25],
      ["Crunchy Dunes Corn Puffs 100g", "pack", 30, 2.1, 3.25, 180, 0.1],
    ],
  },
  biscuits_confectionery: {
    supplier: 1,
    rows: [
      ["Sweet Crescent Digestive Biscuits 400g", "pack", 24, 4.8, 6.95, 270, 0.4],
      ["Sweet Crescent Chocolate Cream 6-pack", "pack", 24, 5.2, 7.5, 270, 0.3],
      ["Sweet Crescent Milk Chocolate Bar 100g", "pcs", 48, 3.1, 4.75, 300, 0.1],
      ["Noor Maamoul Date Cookies 500g", "box", 12, 11.6, 16.95, 180, 0.5],
      ["Sweet Crescent Wafer Rolls 150g", "pack", 30, 3.6, 5.25, 270, 0.15],
      ["Sweet Crescent Assorted Toffees 500g", "jar", 12, 9.9, 14.5, 365, 0.5],
      ["Al Waha Halawa Plain 400g", "tin", 24, 6.7, 9.75, 365, 0.4],
      ["Sweet Crescent Marie Biscuits 200g", "pack", 48, 1.9, 2.95, 270, 0.2],
    ],
  },
  canned_foods: {
    supplier: 2,
    rows: [
      ["Al Waha Tuna Chunks in Oil 185g", "can", 48, 4.1, 5.95, 1080, 0.19],
      ["Al Waha Foul Medames 400g", "can", 24, 2.1, 3.25, 720, 0.4],
      ["Al Waha Chickpeas in Brine 400g", "can", 24, 2.3, 3.5, 720, 0.4],
      ["Sahra Tomato Paste 135g x4", "pack", 12, 4.4, 6.5, 720, 0.55],
      ["Oasis Farms Sweet Corn 340g", "can", 24, 3.2, 4.75, 720, 0.34],
      ["Al Waha Baked Beans 415g", "can", 24, 2.9, 4.25, 720, 0.42],
      ["Sahra Mushroom Slices 400g", "can", 24, 3.4, 4.95, 720, 0.4],
      ["Al Waha Luncheon Meat Chicken 340g", "can", 24, 5.6, 7.95, 720, 0.34],
    ],
  },
  frozen_foods: {
    supplier: 6,
    rows: [
      ["Polar Bay Chicken Nuggets 1kg", "bag", 10, 17.5, 24.95, 270, 1],
      ["Polar Bay Whole Chicken 1.1kg", "pcs", 10, 11.2, 15.95, 365, 1.1],
      ["Polar Bay French Fries 2.5kg", "bag", 4, 13.8, 19.5, 365, 2.5],
      ["Polar Bay Mixed Vegetables 900g", "bag", 12, 6.9, 9.95, 365, 0.9],
      ["Polar Bay Beef Burgers 12pc", "box", 8, 19.6, 27.5, 270, 0.9],
      ["Polar Bay Samosa Vegetable 20pc", "box", 12, 12.1, 17.25, 270, 0.6],
      ["Polar Bay Paratha 20pc", "pack", 8, 10.4, 14.75, 270, 1.6],
      ["Polar Bay Shrimps Peeled 800g", "bag", 10, 29.5, 41.95, 365, 0.8],
    ],
  },
  spices: {
    supplier: 4,
    rows: [
      ["Spice Route Turmeric Powder 200g", "pack", 24, 3.6, 5.5, 540, 0.2],
      ["Spice Route Red Chilli Powder 200g", "pack", 24, 3.9, 5.75, 540, 0.2],
      ["Spice Route Cumin Seeds 200g", "pack", 24, 5.4, 7.95, 540, 0.2],
      ["Spice Route Black Pepper 100g", "jar", 24, 6.8, 9.95, 720, 0.1],
      ["Spice Route Biryani Masala 100g", "box", 48, 3.3, 4.95, 540, 0.1],
      ["Spice Route Cardamom Green 100g", "pack", 24, 14.9, 21.5, 540, 0.1],
      ["Spice Route Saffron 1g", "box", 50, 11.5, 16.95, 720, 0.01],
      ["Spice Route Iodised Salt 1kg", "bag", 24, 1.1, 1.75, 1080, 1],
    ],
  },
  flour_sugar: {
    supplier: 5,
    rows: [
      ["Arabian Mills Chakki Atta 5kg", "bag", 4, 13.6, 18.95, 180, 5],
      ["Arabian Mills Chakki Atta 10kg", "bag", 2, 25.9, 35.5, 180, 10],
      ["Arabian Mills All Purpose Flour 2kg", "bag", 10, 5.1, 7.25, 270, 2],
      ["Sahra White Sugar 2kg", "bag", 10, 6.4, 8.95, 720, 2],
      ["Sahra White Sugar 10kg", "bag", 2, 29.5, 39.95, 720, 10],
      ["Sahra Brown Sugar 1kg", "bag", 12, 5.3, 7.75, 720, 1],
      ["Arabian Mills Semolina 1kg", "bag", 12, 3.9, 5.75, 270, 1],
      ["Arabian Mills Corn Flour 400g", "box", 24, 2.6, 3.95, 365, 0.4],
    ],
  },
};

export const CATEGORY_SKU: Record<ProductCategory, string> = {
  rice_grains: "RG",
  cooking_oils: "OL",
  beverages: "BV",
  dairy: "DY",
  snacks: "SN",
  biscuits_confectionery: "BC",
  canned_foods: "CN",
  frozen_foods: "FZ",
  spices: "SP",
  flour_sugar: "FS",
};

export interface AreaDef {
  area: string;
  city: string;
  emirate: string;
  lat: number;
  lng: number;
  /** Max jitter in degrees — kept small near the coast. */
  spread: number;
}

export const TERRITORY_DEFS: { name: string; emirate: string; color: string; areas: AreaDef[] }[] = [
  {
    name: "Dubai North",
    emirate: "Dubai",
    color: "#3b82f6",
    areas: [
      { area: "Deira", city: "Dubai", emirate: "Dubai", lat: 25.2685, lng: 55.3205, spread: 0.008 },
      { area: "Al Qusais", city: "Dubai", emirate: "Dubai", lat: 25.2755, lng: 55.3795, spread: 0.01 },
      { area: "Mirdif", city: "Dubai", emirate: "Dubai", lat: 25.2185, lng: 55.4185, spread: 0.01 },
      { area: "Al Nahda", city: "Dubai", emirate: "Dubai", lat: 25.2905, lng: 55.3685, spread: 0.007 },
      { area: "International City", city: "Dubai", emirate: "Dubai", lat: 25.1635, lng: 55.4105, spread: 0.008 },
      { area: "Al Karama", city: "Dubai", emirate: "Dubai", lat: 25.2445, lng: 55.3045, spread: 0.005 },
    ],
  },
  {
    name: "Dubai South",
    emirate: "Dubai",
    color: "#10b981",
    areas: [
      { area: "Bur Dubai", city: "Dubai", emirate: "Dubai", lat: 25.2525, lng: 55.2925, spread: 0.005 },
      { area: "Jumeirah", city: "Dubai", emirate: "Dubai", lat: 25.2005, lng: 55.2555, spread: 0.004 },
      { area: "Al Barsha", city: "Dubai", emirate: "Dubai", lat: 25.1065, lng: 55.2005, spread: 0.008 },
      { area: "Jumeirah Lake Towers", city: "Dubai", emirate: "Dubai", lat: 25.0705, lng: 55.1445, spread: 0.004 },
      { area: "Business Bay", city: "Dubai", emirate: "Dubai", lat: 25.1855, lng: 55.2705, spread: 0.005 },
      { area: "Al Quoz", city: "Dubai", emirate: "Dubai", lat: 25.1465, lng: 55.2385, spread: 0.008 },
    ],
  },
  {
    name: "Sharjah & Ajman",
    emirate: "Sharjah",
    color: "#f59e0b",
    areas: [
      { area: "Al Nahda", city: "Sharjah", emirate: "Sharjah", lat: 25.3025, lng: 55.3755, spread: 0.006 },
      { area: "Al Majaz", city: "Sharjah", emirate: "Sharjah", lat: 25.3245, lng: 55.3885, spread: 0.004 },
      { area: "Rolla", city: "Sharjah", emirate: "Sharjah", lat: 25.3555, lng: 55.3925, spread: 0.004 },
      { area: "Industrial Area 4", city: "Sharjah", emirate: "Sharjah", lat: 25.3055, lng: 55.4125, spread: 0.008 },
      { area: "Al Nuaimiya", city: "Ajman", emirate: "Ajman", lat: 25.3925, lng: 55.4555, spread: 0.006 },
      { area: "Al Jurf", city: "Ajman", emirate: "Ajman", lat: 25.4105, lng: 55.4905, spread: 0.008 },
    ],
  },
  {
    name: "Abu Dhabi",
    emirate: "Abu Dhabi",
    color: "#8b5cf6",
    areas: [
      { area: "Al Khalidiyah", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.4705, lng: 54.3505, spread: 0.005 },
      { area: "Mussafah", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.3505, lng: 54.5025, spread: 0.012 },
      { area: "Khalifa City", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.4205, lng: 54.5785, spread: 0.01 },
      { area: "Al Muroor", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.4605, lng: 54.3905, spread: 0.006 },
      { area: "Mohammed Bin Zayed City", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.3355, lng: 54.5455, spread: 0.01 },
      { area: "Al Shamkha", city: "Abu Dhabi", emirate: "Abu Dhabi", lat: 24.3905, lng: 54.7055, spread: 0.01 },
    ],
  },
];

export const NAME_PREFIXES = [
  "Al Barakah", "Green Valley", "Sunrise", "Blue Lagoon", "Al Fajr", "Palm Grove", "Golden Spoon", "Al Manara", "Silver Sands", "Crescent Moon",
  "Al Reef", "Royal Taste", "Fresh Basket", "Al Safa Corner", "Desert Rose", "Starlight", "Al Hikma", "Ocean Pearl", "City Choice", "Al Madina",
  "Family Corner", "Al Yasmeen", "Bright Day", "Emerald", "Al Shams", "Spice Route", "Tasty Bite", "Al Wafa", "Grand Harbour", "Al Khayma",
  "Al Raha", "Citrus Leaf", "Al Bustan", "Happy Home", "Al Diyafa", "Saffron House", "Al Mizhar", "Kite Corner", "Twin Palms", "Al Ward",
  "Morning Star", "Al Sahel", "Cedar Tree", "Lotus", "Al Qamar", "Harvest Moon", "Al Anwar", "Daily Fresh", "Pearl Gate", "Al Jazira",
];

export const CATEGORY_SUFFIX: Record<CustomerCategory, string[]> = {
  supermarket: ["Supermarket", "Hypermarket"],
  grocery: ["Grocery", "Foodstuff"],
  restaurant: ["Restaurant", "Grill Restaurant"],
  cafeteria: ["Cafeteria", "Cafe"],
  hotel: ["Hotel", "Hotel Apartments"],
  wholesaler: ["Foodstuff Trading LLC", "General Trading"],
  retail: ["Mini Mart", "Baqala"],
};

export const FIRST_NAMES = ["Ahmed", "Mohammed", "Ali", "Hassan", "Rajesh", "Suresh", "Abdul", "Kareem", "Sanjay", "Hamza", "Salim", "Vijay", "Naveen", "Youssef", "Fatima", "Mariam", "Aisha", "Sara", "Joseph", "Thomas", "Anil", "Shafeeq", "Nadeem", "Ramesh"];
export const LAST_NAMES = ["Rahman", "Abdullah", "Pillai", "Saleh", "Mathew", "Nasser", "Varghese", "Hamdan", "Iqbal", "Kurian", "Farooq", "Haddad", "Menon", "Shaikh", "Joseph", "Kassem", "Thomas", "Hussain"];

export const REPS = [
  "Arjun Menon", "Imran Qureshi", "Faisal Haddad", "Joseph Mathew", "Bilal Siddiqui",
  "Sameer Nair", "Omar Khalil", "Ravi Kumar", "Anwar Hussain", "Nikhil Das",
];

export const STAFF: { name: string; role: "general_manager" | "sales_manager" | "warehouse_manager" | "accountant" | "dispatcher" }[] = [
  { name: "Layla Hassan", role: "general_manager" },
  { name: "Karim Mansour", role: "sales_manager" },
  { name: "Priya Raman", role: "warehouse_manager" },
  { name: "Grace Fernandes", role: "accountant" },
  { name: "Yousef Darwish", role: "dispatcher" },
];

export const VEHICLE_DEFS: { name: string; plate: string; type: "chiller_van" | "dry_van" | "pickup" | "light_truck"; make: string; model: string; year: number; capacityKg: number; territory: number }[] = [
  { name: "Van 01", plate: "DXB K 48213", type: "chiller_van", make: "Toyota", model: "Hiace Chiller", year: 2022, capacityKg: 1200, territory: 0 },
  { name: "Van 02", plate: "DXB L 30577", type: "dry_van", make: "Nissan", model: "Urvan", year: 2021, capacityKg: 1300, territory: 0 },
  { name: "Van 03", plate: "DXB M 11942", type: "dry_van", make: "Toyota", model: "Hiace", year: 2023, capacityKg: 1300, territory: 0 },
  { name: "Van 04", plate: "DXB N 77208", type: "chiller_van", make: "Isuzu", model: "D-Max Reefer", year: 2022, capacityKg: 1000, territory: 1 },
  { name: "Van 05", plate: "DXB P 56631", type: "dry_van", make: "Hyundai", model: "H-1 Cargo", year: 2020, capacityKg: 1100, territory: 1 },
  { name: "Van 06", plate: "DXB R 20456", type: "light_truck", make: "Mitsubishi", model: "Canter", year: 2021, capacityKg: 3000, territory: 1 },
  { name: "Van 07", plate: "SHJ 3 21455", type: "dry_van", make: "Toyota", model: "Hiace", year: 2022, capacityKg: 1300, territory: 2 },
  { name: "Van 08", plate: "AJM B 6618", type: "chiller_van", make: "Nissan", model: "NV350 Chiller", year: 2023, capacityKg: 1100, territory: 2 },
  { name: "Van 09", plate: "AUH 12 30981", type: "chiller_van", make: "Toyota", model: "Hiace Chiller", year: 2022, capacityKg: 1200, territory: 3 },
  { name: "Van 10", plate: "AUH 16 44120", type: "light_truck", make: "Isuzu", model: "NPR", year: 2021, capacityKg: 3500, territory: 3 },
];
