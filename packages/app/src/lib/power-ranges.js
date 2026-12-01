// The charging power ranges users filter by, [minKw, maxKw) (the map's
// filter panel and the admin price chart; packages/worker/src/price-spread.js
// has the same values).
const POWER_RANGES = [
  { value: "under-50", label: "< 50 kW", minKw: 0, maxKw: 50 },
  { value: "50-150", label: "50–150 kW", minKw: 50, maxKw: 150 },
  { value: "150-300", label: "150–300 kW", minKw: 150, maxKw: 300 },
  { value: "300-plus", label: "300+ kW", minKw: 300 },
];

export { POWER_RANGES };
