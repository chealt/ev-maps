// Where a charger's pin sits next to its details panel, and how far to pan
// the map so the panel doesn't cover it: plain geometry, so GoogleMap.js
// only reads the map's center and zoom and the panel's layout, and the unit
// tests (details-view.test.js) check every case.

// A pin's size on the map, in pixels, roughly (--marker-size and its tip).
const PIN_SIZE = 40;
const TILE_SIZE = 256;

// A location's pixel in the whole world's map at a zoom (Web Mercator, as
// Google Maps draws it).
const worldPixel = ({ lat, lng }, zoom) => {
  const scale = TILE_SIZE * 2 ** zoom;
  const sin = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
};

// Whether the panel ({ left, top, width, height }, in the map's pixels)
// covers the pin of a location, on a map ({ center, zoom, width, height }).
// The pin stands above its location.
const isPinCovered = (location, map, panel) => {
  const center = worldPixel(map.center, map.zoom);
  const point = worldPixel(location, map.zoom);
  const x = point.x - center.x + map.width / 2;
  const y = point.y - center.y + map.height / 2;
  const pin = { left: x - PIN_SIZE / 2, right: x + PIN_SIZE / 2, top: y - PIN_SIZE, bottom: y };
  return (
    pin.right > panel.left &&
    pin.left < panel.left + panel.width &&
    pin.bottom > panel.top &&
    pin.top < panel.top + panel.height
  );
};

// The panBy({ x, y }) that moves the map's center to the middle of the part
// the panel leaves visible: above a bottom sheet (a panel as wide as the
// map), right of a side panel otherwise.
const visibleAreaPan = (map, panel) => {
  const isBottomSheet = panel.width >= map.width - 1;
  const target = isBottomSheet
    ? { x: map.width / 2, y: panel.top / 2 }
    : { x: (panel.left + panel.width + map.width) / 2, y: map.height / 2 };
  // Panning the view by (dx, dy) moves the content by (-dx, -dy).
  return { x: map.width / 2 - target.x, y: map.height / 2 - target.y };
};

export { PIN_SIZE, isPinCovered, visibleAreaPan, worldPixel };
