import { useEffect, useRef } from 'react';
import { formatCompactAmount, formatFlowAmount, type ResellerFlowRecord } from '../../lib/userFlow';

type Props = {
  record: ResellerFlowRecord;
  className?: string;
};

type Palette = {
  paper: string;
  ink: string;
  accent: string;
  accentAlt: string;
  rule: string;
};

const FONT_STACK = '"Instrument Sans", "Hind Siliguri", "Plus Jakarta Sans", Arial, sans-serif';

const PALETTES: Palette[] = [
  {
    paper: '#e78e52',
    ink: '#20231c',
    accent: '#d9fa70',
    accentAlt: '#fffefa',
    rule: 'rgba(32, 35, 28, 0.42)',
  },
  {
    paper: '#23291f',
    ink: '#d9fa70',
    accent: '#bba4ea',
    accentAlt: '#f6f6f0',
    rule: 'rgba(217, 250, 112, 0.36)',
  },
  {
    paper: '#c7b4f3',
    ink: '#22251e',
    accent: '#d9fa70',
    accentAlt: '#fffefa',
    rule: 'rgba(34, 37, 30, 0.38)',
  },
  {
    paper: '#fffefa',
    ink: '#22251e',
    accent: '#bba4ea',
    accentAlt: '#d9fa70',
    rule: 'rgba(34, 37, 30, 0.25)',
  },
];

const MONTHS_LOOKBACK = 12;

function unit(seed: number, salt: number): number {
  const value = Math.sin(seed * 0.0001 + salt * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function normalizeMonthly(record: ResellerFlowRecord): number[] {
  const peak = Math.max(1, record.peakMonthCount);
  return record.monthly.map((bucket) => bucket.count / peak);
}

function activeMonths(record: ResellerFlowRecord): number {
  return record.monthly.filter((bucket) => bucket.count > 0).length;
}

function clampLine(line: string, maxLength = 20): string {
  if (line.length <= maxLength) return line;
  return `${line.slice(0, maxLength - 1).trimEnd()}…`;
}

function splitTitle(raw: string): string[] {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return ['RESELLER', 'RECORD'];
  const upper = clean.toLocaleUpperCase('en-US');
  const words = upper.split(' ');
  if (words.length === 1) {
    if (upper.length <= 12) return [upper];
    const middle = Math.ceil(upper.length / 2);
    return [clampLine(upper.slice(0, middle)), clampLine(upper.slice(middle))];
  }

  let bestIndex = 1;
  let bestDifference = Number.POSITIVE_INFINITY;
  for (let index = 1; index < words.length; index += 1) {
    const left = words.slice(0, index).join(' ');
    const right = words.slice(index).join(' ');
    const difference = Math.abs(left.length - right.length);
    if (difference < bestDifference) {
      bestDifference = difference;
      bestIndex = index;
    }
  }

  return [
    clampLine(words.slice(0, bestIndex).join(' ')),
    clampLine(words.slice(bestIndex).join(' ')),
  ];
}

function drawSignalLines(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  record: ResellerFlowRecord,
  series: number[]
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(30, 74, 452, 238);
  ctx.clip();
  ctx.translate(256 + (unit(record.seed, 1) - 0.5) * 28, 193 + (unit(record.seed, 2) - 0.5) * 16);
  ctx.rotate(-0.3 + (unit(record.seed, 3) - 0.5) * 0.08);

  const contourCount = 35;
  const step = 320 / (contourCount - 1);
  for (let index = 0; index < contourCount; index += 1) {
    const baseY = -160 + index * step;
    const sample = series[index % series.length];
    const amplitude = 5 + sample * 20 + unit(record.seed, index + 10) * 9;
    const frequency = 0.016 + unit(record.seed, index + 60) * 0.02;
    const phase = unit(record.seed, index + 110) * Math.PI * 2;

    ctx.beginPath();
    for (let x = -330; x <= 330; x += 12) {
      const envelope = Math.exp(-(x * x) / (2 * 128 * 128));
      const y = baseY + Math.sin(x * frequency + phase) * amplitude * envelope;
      if (x === -330) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const emphasised = index % 6 === 0;
    ctx.lineWidth = emphasised ? 2.5 : 1.25;
    ctx.strokeStyle = palette.ink;
    ctx.globalAlpha = emphasised ? 0.92 : 0.6;
    ctx.stroke();
  }

  const dotRadius = 13 + series[series.length - 1] * 17;
  const dotX = 128 + unit(record.seed, 4) * 40;
  const dotY = -128 + unit(record.seed, 5) * 24;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(dotX, dotY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(dotX, dotY, Math.max(3, dotRadius * 0.22), 0, Math.PI * 2);
  ctx.fillStyle = palette.ink;
  ctx.fill();
  ctx.restore();
}

function drawNestedEllipses(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  record: ResellerFlowRecord,
  series: number[]
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(30, 74, 452, 238);
  ctx.clip();

  const peak = Math.max(...series);
  const average = series.reduce((sum, value) => sum + value, 0) / Math.max(1, series.length);
  const centerX = 252 + (unit(record.seed, 7) - 0.5) * 26;
  const centerY = 190 + (unit(record.seed, 8) - 0.5) * 16;
  const count = 9 + Math.round(peak * 4) + (record.seed % 2);
  const outerX = 136 + peak * 26;
  const outerY = outerX * (0.48 + average * 0.18);

  ctx.translate(centerX, centerY);
  ctx.rotate(-0.3 + (unit(record.seed, 9) - 0.5) * 0.14);

  for (let index = 0; index < count; index += 1) {
    const progress = index / Math.max(1, count - 1);
    const radiusX = 22 + progress * outerX;
    const radiusY = 12 + progress * outerY;
    ctx.beginPath();
    ctx.ellipse(0, 0, radiusX, radiusY, 0.12 * Math.sin(index), 0, Math.PI * 2);
    if (index % 4 === 0) {
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = palette.ink;
      ctx.globalAlpha = 0.95;
    } else if (index % 4 === 2) {
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.9;
    } else {
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = palette.accent;
      ctx.globalAlpha = 0.55;
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(-outerX * 0.32, outerY * 0.25, 12 + peak * 12, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-outerX * 0.32, outerY * 0.25, 4 + peak * 3, 0, Math.PI * 2);
  ctx.fillStyle = palette.paper;
  ctx.fill();
  ctx.restore();
}

function drawVelvetPetals(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  record: ResellerFlowRecord,
  series: number[]
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(30, 74, 452, 238);
  ctx.clip();

  const peak = Math.max(...series);
  const centerX = 256 + (unit(record.seed, 11) - 0.5) * 20;
  const centerY = 193 + (unit(record.seed, 12) - 0.5) * 12;
  const petals = 8 + Math.round(peak * 4) + (record.seed % 2);
  const baseRotation = (unit(record.seed, 13) - 0.5) * 0.5;

  ctx.translate(centerX, centerY);
  for (let index = 0; index < petals; index += 1) {
    const angle = baseRotation + (index / petals) * Math.PI * 2;
    const length = 122 + series[index % series.length] * 48;
    const halfWidth = 36 + series[(index + 4) % series.length] * 16;
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.bezierCurveTo(length * 0.3, -halfWidth, length * 0.78, -halfWidth * 0.82, length, 0);
    ctx.bezierCurveTo(length * 0.78, halfWidth * 0.82, length * 0.3, halfWidth, 14, 0);
    ctx.closePath();
    if (index % 3 === 2) {
      ctx.fillStyle = palette.accent;
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 254, 250, 0.16)';
      ctx.fill();
    }
    ctx.lineWidth = index % 3 === 2 ? 2.4 : 1.7;
    ctx.strokeStyle = palette.ink;
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(0, 0, 27, 0, Math.PI * 2);
  ctx.fillStyle = palette.paper;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = palette.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fillStyle = palette.ink;
  ctx.fill();
  ctx.restore();
}

function traceSmoothCurve(ctx: CanvasRenderingContext2D, points: Array<{ x: number; y: number }>) {
  if (!points.length) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const point = points[index];
    const midpoint = (previous.x + point.x) / 2;
    ctx.bezierCurveTo(midpoint, previous.y, midpoint, point.y, point.x, point.y);
  }
}

function drawPulseBars(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  _record: ResellerFlowRecord,
  _series: number[],
  monthly: ResellerFlowRecord['monthly']
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(30, 74, 452, 238);
  ctx.clip();

  const baseline = 288;
  [110, 168, 228, baseline].forEach((y) => {
    ctx.beginPath();
    ctx.moveTo(44, y);
    ctx.lineTo(468, y);
    ctx.strokeStyle = palette.rule;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  const peakValue = Math.max(...monthly.map((bucket) => bucket.count), 1);
  const step = (468 - 44) / MONTHS_LOOKBACK;
  const barWidth = 19;
  const curvePoints: Array<{ x: number; y: number }> = [];

  monthly.forEach((month, index) => {
    const value = month.count / peakValue;
    const height = 8 + value * 156;
    const x = 44 + index * step + (step - barWidth) / 2;
    const y = baseline - height;
    const isPeak = month.count > 0 && month.count === peakValue;
    ctx.beginPath();
    roundRect(ctx, x, y, barWidth, height, 5);
    ctx.fillStyle = isPeak ? palette.accentAlt : palette.accent;
    ctx.globalAlpha = isPeak ? 1 : 0.72;
    ctx.fill();
    if (isPeak) {
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.ink;
      ctx.stroke();
    }
    curvePoints.push({ x: x + barWidth / 2, y: y - 9 });
  });

  ctx.globalAlpha = 1;
  ctx.beginPath();
  traceSmoothCurve(ctx, curvePoints);
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = palette.ink;
  ctx.stroke();

  curvePoints.forEach((point, index) => {
    if (index !== 0 && index !== curvePoints.length - 1 && index % 3 !== 0) return;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = palette.ink;
    ctx.fill();
  });

  ctx.restore();
}

function drawFlowSleeve(ctx: CanvasRenderingContext2D, record: ResellerFlowRecord) {
  const variant = Math.abs(record.variant) % PALETTES.length;
  const palette = PALETTES[variant];
  const series = normalizeMonthly(record);
  const status = record.status || 'active';
  const role = record.role || 'reseller';

  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, 512, 512);

  if (variant === 0) drawSignalLines(ctx, palette, record, series);
  else if (variant === 1) drawNestedEllipses(ctx, palette, record, series);
  else if (variant === 2) drawVelvetPetals(ctx, palette, record, series);
  else drawPulseBars(ctx, palette, record, series, record.monthly);

  // Fine print frame and registration marks
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.rule;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(13, 13, 486, 486);
  ctx.beginPath();
  ctx.moveTo(30, 62);
  ctx.lineTo(482, 62);
  ctx.moveTo(30, 322);
  ctx.lineTo(482, 322);
  ctx.moveTo(30, 458);
  ctx.lineTo(482, 458);
  ctx.moveTo(22, 193);
  ctx.lineTo(30, 193);
  ctx.moveTo(482, 193);
  ctx.lineTo(490, 193);
  ctx.moveTo(256, 66);
  ctx.lineTo(256, 74);
  ctx.moveTo(256, 312);
  ctx.lineTo(256, 320);
  ctx.stroke();

  ctx.fillStyle = palette.ink;
  ctx.textBaseline = 'alphabetic';

  // Top metadata
  ctx.globalAlpha = 0.88;
  ctx.font = `700 10px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('BEXOBD / FLOW RECORD', 36, 47);
  ctx.textAlign = 'right';
  ctx.fillText(`${record.sellerCode} · 12M`, 476, 47);

  // Credit line
  ctx.font = `700 9px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('RESELLER FLOW RECORD · SIDE A', 36, 340);
  ctx.textAlign = 'right';
  ctx.fillText(`12 MONTHS · ${activeMonths(record)} ACTIVE · 33⅓`, 476, 340);

  // Oversize two-line title
  const titleLines = splitTitle(record.name);
  const maxTitleWidth = 436;
  let fontSize = 50;
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  while (fontSize > 22) {
    ctx.font = `700 ${fontSize}px ${FONT_STACK}`;
    const widest = Math.max(...titleLines.map((line) => ctx.measureText(line).width));
    if (widest <= maxTitleWidth) break;
    fontSize -= 2;
  }
  const lineHeight = fontSize * 1.01;
  const lastBaseline = 441;
  const firstBaseline = lastBaseline - (titleLines.length - 1) * lineHeight;
  titleLines.forEach((line, index) => {
    ctx.fillText(line, 36, firstBaseline + index * lineHeight);
  });

  // Footer metrics
  ctx.globalAlpha = 0.9;
  ctx.font = `700 10px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `SIDE A · ${record.orderCount} ORDERS · ৳${formatCompactAmount(record.totalSales)} SALES`,
    36,
    481
  );
  ctx.textAlign = 'right';
  ctx.fillText(`${role.toUpperCase()} · ${status.toUpperCase()}`, 476, 481);
  ctx.globalAlpha = 1;
}

export default function UserFlowRecordCanvas({ record, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let frame = 0;

    const draw = () => {
      if (cancelled) return;
      const cssSize = canvas.clientWidth || 220;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const pixelSize = Math.max(96, Math.round(cssSize * dpr));
      if (canvas.width !== pixelSize) {
        canvas.width = pixelSize;
        canvas.height = pixelSize;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const scale = pixelSize / 512;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawFlowSleeve(ctx, record);
    };

    const scheduleDraw = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    };

    scheduleDraw();
    const observer = new ResizeObserver(scheduleDraw);
    observer.observe(canvas);

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts?.ready) {
      fonts.ready.then(() => { if (!cancelled) scheduleDraw(); }).catch(() => {});
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [record]);

  const label = `${record.name} flow record artwork: ${record.orderCount} orders and ৳${formatFlowAmount(record.totalSales)} in sales over the last 12 months.`;

  return (
    <canvas
      ref={canvasRef}
      className={className ? `bexo-flow-canvas ${className}` : 'bexo-flow-canvas'}
      role="img"
      aria-label={label}
    />
  );
}
