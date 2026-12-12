// Tiny dependency-free SVG charts: a sparkline and an interactive line/area chart.

const NS = "http://www.w3.org/2000/svg";
const UP = "#22c55e";
const DOWN = "#f43f5e";

export const trendColor = (first, last) => (last >= first ? UP : DOWN);

export function sparkline(values, { width = 120, height = 34, color } = {}) {
  if (!values || values.length < 2) return `<svg viewBox="0 0 ${width} ${height}"></svg>`;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const c = color || trendColor(values[0], values[values.length - 1]);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`);
  const id = "g" + Math.random().toString(36).slice(2, 8);
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="spark-svg">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".28"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
    <polygon points="0,${height} ${pts.join(" ")} ${width},${height}" fill="url(#${id})"/>
    <polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
  </svg>`;
}

/**
 * lineChart(container, {
 *   series: [{ name, points: [{t: Date|string, v: number}], color, fill }],
 *   height, formatValue(v), formatTime(date), baseline (number, dashed line)
 * })
 */
export function lineChart(container, opts) {
  const { series, height = 300, formatValue = (v) => v.toFixed(2), formatTime = (d) => d.toLocaleString(), baseline } = opts;
  container.innerHTML = "";
  container.classList.add("chart");
  const usable = series.filter((s) => s.points && s.points.length > 1);
  if (!usable.length) {
    container.innerHTML = `<div class="empty">Not enough data to chart yet.</div>`;
    return;
  }

  const width = Math.max(320, container.clientWidth || 800);
  const pad = { top: 16, right: 64, bottom: 26, left: 8 };
  const w = width - pad.left - pad.right;
  const h = height - pad.top - pad.bottom;
  const main = usable[0];
  const n = main.points.length;
  const all = usable.flatMap((s) => s.points.map((p) => p.v)).concat(baseline != null ? [baseline] : []);
  let min = Math.min(...all);
  let max = Math.max(...all);
  const padV = (max - min || Math.abs(max) || 1) * 0.08;
  min -= padV;
  max += padV;
  const x = (i, len) => pad.left + (len <= 1 ? 0 : (i / (len - 1)) * w);
  const y = (v) => pad.top + h - ((v - min) / (max - min)) * h;

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("height", height);
  let html = "";

  // grid + y labels
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    const yy = y(v).toFixed(1);
    html += `<line x1="${pad.left}" x2="${pad.left + w}" y1="${yy}" y2="${yy}" stroke="#1a1a1f"/>`;
    html += `<text x="${pad.left + w + 8}" y="${yy}" dy="4" fill="#55555c" font-size="11" font-family="ui-monospace,monospace">${formatValue(v)}</text>`;
  }
  // x labels
  const times = main.points.map((p) => new Date(p.t));
  for (let i = 0; i < 5; i++) {
    const idx = Math.round((i / 4) * (n - 1));
    const anchor = i === 0 ? "start" : i === 4 ? "end" : "middle";
    html += `<text x="${x(idx, n).toFixed(1)}" y="${height - 6}" fill="#55555c" font-size="11" text-anchor="${anchor}">${formatTime(times[idx], true)}</text>`;
  }
  if (baseline != null) {
    html += `<line x1="${pad.left}" x2="${pad.left + w}" y1="${y(baseline)}" y2="${y(baseline)}" stroke="#55555c" stroke-dasharray="3 4"/>`;
  }

  usable.forEach((s, si) => {
    const len = s.points.length;
    const pts = s.points.map((p, i) => `${x(i, len).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    if (s.fill) {
      const id = `cg${si}${Math.random().toString(36).slice(2, 7)}`;
      html += `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".25"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>`;
      html += `<polygon points="${pad.left},${pad.top + h} ${pts} ${x(len - 1, len)},${pad.top + h}" fill="url(#${id})"/>`;
    }
    html += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="${si === 0 ? 2 : 1.5}" ${si ? 'stroke-dasharray="4 3" opacity=".8"' : ""} stroke-linejoin="round"/>`;
  });

  html += `<g class="hover" style="display:none"><line class="hl" y1="${pad.top}" y2="${pad.top + h}" stroke="#3a3a42"/>${usable
    .map((s) => `<circle r="4" fill="${s.color}" stroke="#000" stroke-width="2"/>`)
    .join("")}</g>`;
  html += `<rect x="${pad.left}" y="${pad.top}" width="${w}" height="${h}" fill="transparent" class="hit"/>`;
  svg.innerHTML = html;
  container.appendChild(svg);

  const tip = document.createElement("div");
  tip.className = "tip";
  tip.style.display = "none";
  container.appendChild(tip);

  const hover = svg.querySelector(".hover");
  const line = svg.querySelector(".hl");
  const dots = [...hover.querySelectorAll("circle")];
  const hit = svg.querySelector(".hit");

  const move = (evt) => {
    const rect = svg.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const px = ((clientX - rect.left) / rect.width) * width;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - pad.left) / w) * (n - 1))));
    const xx = x(i, n);
    hover.style.display = "";
    line.setAttribute("x1", xx);
    line.setAttribute("x2", xx);
    const rows = usable.map((s, si) => {
      const j = Math.round((i / (n - 1 || 1)) * (s.points.length - 1));
      const p = s.points[j];
      dots[si].setAttribute("cx", x(j, s.points.length));
      dots[si].setAttribute("cy", y(p.v));
      return `<div>${usable.length > 1 ? `<span style="color:${s.color}">●</span> ${s.name}: ` : ""}<b>${formatValue(p.v)}</b></div>`;
    });
    tip.innerHTML = `${rows.join("")}<div style="color:#8b8b93;margin-top:2px">${formatTime(times[i], false)}</div>`;
    tip.style.display = "";
    const left = (xx / width) * rect.width;
    tip.style.left = `${Math.max(60, Math.min(rect.width - 60, left))}px`;
    tip.style.top = `-6px`;
    if (opts.onHover) opts.onHover(i, main.points[i]);
  };
  const leave = () => {
    hover.style.display = "none";
    tip.style.display = "none";
    if (opts.onHover) opts.onHover(null);
  };
  hit.addEventListener("mousemove", move);
  hit.addEventListener("touchmove", move, { passive: true });
  hit.addEventListener("mouseleave", leave);
  hit.addEventListener("touchend", leave);
}
