import { useId } from 'react';

interface ResourceChartProps {
  label: string;
  valueText: string;
  limitText: string;
  values: number[];
  max: number;
  strokeColor: string;
  fillColor: string;
}

export function ResourceChart({
  label,
  valueText,
  limitText,
  values,
  max,
  strokeColor,
  fillColor,
}: ResourceChartProps) {
  const gradId = useId();
  const safeMax = Math.max(1, max);
  const width = 320;
  const height = 88;
  const padY = 8;
  const plotH = height - padY * 2;

  const series = values.length >= 2 ? values : [0, ...(values.length === 1 ? values : [0])];
  const stepX = width / Math.max(1, series.length - 1);

  const coords = series.map((v, i) => {
    const ratio = Math.max(0, Math.min(1, v / safeMax));
    const x = Number((i * stepX).toFixed(1));
    const y = Number((height - padY - ratio * plotH).toFixed(1));
    return { x, y };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height} L 0 ${height} Z`;

  return (
    <div className="bg-[#0D131F] border border-slate-800/90 rounded-lg p-4">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <div className="font-mono tabular-nums text-right">
          <span className="text-sm font-semibold text-slate-100">{valueText}</span>
          <span className="text-xs text-slate-500"> / {limitText}</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[88px] overflow-visible block"
        role="img"
        aria-label={`${label}: ${valueText} of ${limitText}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillColor} stopOpacity="0.32" />
            <stop offset="100%" stopColor={fillColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <line x1="0" y1={padY} x2={width} y2={padY} stroke="#1E293B" strokeDasharray="3 3" strokeWidth="1" />
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="#1E293B"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1="0"
          y1={height - padY}
          x2={width}
          y2={height - padY}
          stroke="#1E293B"
          strokeWidth="1"
        />
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
