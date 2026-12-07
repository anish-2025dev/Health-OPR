/* Geometry helpers for the chart primitives in components/charts.jsx. */

/** Smooth path through points (horizontal-midpoint cubic curves, as on the design board). */
export function smoothPath(points) {
  if (!points.length) return '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length; i++) {
    const mid = (points[i - 1][0] + points[i][0]) / 2;
    d += ` C${mid},${points[i - 1][1]} ${mid},${points[i][1]} ${points[i][0]},${points[i][1]}`;
  }
  return d;
}

/** Scales values into [x, y] points inside a width × height box (with vertical padding). */
export function scalePoints(values, width, height, pad = 8) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values.map((v, i) => [
    Math.round(i * step * 10) / 10,
    Math.round((height - pad - ((v - min) / span) * (height - pad * 2)) * 10) / 10,
  ]);
}
